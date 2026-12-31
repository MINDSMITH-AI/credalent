// Builds the candidates module for an app (ADR-002: only apps import this).
import { auditReasonSchema, type AuditContract } from '@credalent/audit';
// The subpath: the package's index also loads the migrator, which the web bundle cannot.
import type { Db, Tx } from '@credalent/db';
import { inWholeWorkspace } from '@credalent/db/tenant-policy';
import { asWholeWorkspace, withCandidateAccount, withWorkspace } from '@credalent/db/with-workspace';
import type { PeopleInReach } from './application/reach.ts';
import { enqueue } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { randomInt } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { WorkspacesContract } from '@credalent/workspaces';
import { archiveUseCases, type LiveProcessReads } from './application/archive.ts';
import { mergeUseCases, type MergePorts } from './application/merge.ts';
import { notesUseCases, type NotePorts } from './application/notes.ts';
import {
  correctEmailUseCase,
  correctNameUseCase,
  peopleUseCases,
  recordCvContact,
  throughMerges,
} from './application/people.ts';
import { PersonCreatedV1, type CandidatesContract } from './contracts/index.ts';
import { isEmailOnFile, UNNAMED_APPLICANT } from './domain/person.ts';
import { checkCode, deletionCodeHash, issued, onOpen } from './domain/deletionCode.ts';
import { candidateStore, deletionStore, noteStore, notWithdrawn } from './infrastructure/repository.ts';
import { approveErasure, erasureStuck, readErasureProgress, rerunErasure } from './infrastructure/erasure.ts';
import {
  duePrivacyLapses,
  lapsePrivacyRequest,
  privacyRequestQueue,
  takeCorrectionText as takeText,
  type CorrectionBell,
} from './infrastructure/privacyRequests.ts';
import { deletionRequest, outbox, person as personTable } from './infrastructure/schema.ts';

export { approveErasure, candidatesErasure as personErasure, createErasureHandlers } from './infrastructure/erasure.ts';
// AIV-P5-061: "Correct my data".
export {
  confirmPrivacyRequest,
  createCorrections,
  createPrivacyRequest,
  eraseAccountPrivacyRequests,
  openPrivacyRequest,
  readPrivacyLink,
  replacePrivacyToken,
  saveCorrectionText,
  takeCorrectionText,
  type CorrectionBell,
  type CorrectionRequest,
  type Corrections,
  type Holder,
  type PrivacyLink,
} from './infrastructure/privacyRequests.ts';
export type { PrivacyKind } from './domain/privacyRequest.ts';

/**
 * What merging duplicates (AIV-P1-018) needs from other modules, wired by the app: the audit log (which a name
 * correction writes to as well, AIV-P1-165), and intake's and evidence's records about a person (their compositions'
 * `applicationRecords` and `evidenceRecords`). Team notes (AIV-P1-208) need the audit log and `candidateJob`, intake's
 * `createCandidateJobResolver(jobs)`; without it the notes calls throw. Archiving (AIV-P2-140) needs the audit log and
 * `liveProcess`; a new application's restore needs the audit log.
 */
type MergeWiring = {
  audit: Pick<AuditContract, 'record'>;
  applications: MergePorts['applications'];
  evidence: MergePorts['evidence'];
  candidateJob?: NotePorts['candidateJob'];
  /** The people a recruiter in a group reaches (ADR-029 point 11); without it they reach nobody. */
  peopleInReach?: PeopleInReach;
  /** What archiving reads to refuse a person in a live process (AIV-P2-140); without it the archive calls throw. */
  liveProcess?: LiveProcessReads;
};

const notWired = async (): Promise<never> => {
  throw new Error('Duplicate merge is not wired in this app');
};

/**
 * Every call runs in the request's `withWorkspace` transaction (`ctx.tx`), so no pool is needed here.
 * `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. Without `merging` (the seed, other modules'
 * tests) nothing merges: `findOrCreatePerson` uses the earliest match and the merge calls throw.
 */
export function createCandidates(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace' | 'getSettings'>,
  now: () => Date = () => new Date(),
  merging?: MergeWiring,
): CandidatesContract {
  const authorize: MergePorts['authorize'] = (ctx, action, resource) => workspaces.authorize(ctx, action, resource);
  const reach = merging?.peopleInReach ? { peopleInReach: merging.peopleInReach } : {};
  const merges =
    merging &&
    mergeUseCases({
      storeFor: candidateStore,
      authorize,
      ...reach,
      applications: merging.applications,
      evidence: merging.evidence,
      undoDays: async (ctx) => (await workspaces.getSettings(ctx)).mergeUndoDays,
      audit: (ctx, system, entry) =>
        merging.audit.record(
          {
            tx: ctx.tx,
            workspaceId: ctx.workspaceId,
            actor: system ? { type: 'system' } : { type: 'user', id: ctx.userId },
          },
          entry,
        ),
      newId: () => uuidv7(),
      now,
    });
  return {
    ...peopleUseCases({
      storeFor: candidateStore,
      publishPersonCreated: (tx, person) =>
        enqueue(tx, outbox, PersonCreatedV1, {
          workspaceId: person.workspaceId,
          payload: { personId: person.id },
          dedupeKey: `person:${person.id}`,
          occurredAt: person.createdAt,
        }),
      authorize,
      ...reach,
      // Only where a scope is set: anyone else's transaction has none to lift, and a 200-CV save would pay two
      // statements a person for nothing.
      asWorkspace: (ctx, work) => (ctx.reach ? asWholeWorkspace(ctx.tx, work) : work()),
      isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
      newId: () => uuidv7(),
      now,
      ...(merges && {
        autoMerge: (ctx, survivorId, mergedId, reason) =>
          asWholeWorkspace(ctx.tx, () => merges.merge(ctx, survivorId, mergedId, { reason, automatic: true })),
      }),
      ...(merging && {
        auditRestoredOnArrival: (ctx, personId) =>
          merging.audit.record(
            { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'system' } },
            {
              action: 'candidate.restored',
              subject: { type: 'candidate', id: personId },
              note: 'New application received',
            },
          ),
      }),
    }),
    ...(merging?.liveProcess
      ? archiveUseCases({
          storeFor: candidateStore,
          authorize,
          ...reach,
          reads: merging.liveProcess,
          // The reason is the note; never a name (AGENTS.md 1.2).
          audit: (ctx, action, personId, reason) =>
            merging.audit.record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              { action, subject: { type: 'candidate', id: personId }, note: reason },
            ),
          now,
        })
      : { previewArchive: notWired, archivePeople: notWired, restorePeople: notWired }),
    detectDuplicates: merges?.detectDuplicates ?? notWired,
    previewMerge: merges?.previewMerge ?? notWired,
    // A merge and its undo move a person's records on every job (AIV-P1-410): under a narrowed job scope they would
    // silently leave the other jobs' rows behind. A recruiter in a group is left narrowed: a merge that reaches a job
    // they cannot see is refused (AIV-P2-219), which needs that job to stay unseen.
    // SAFETY: mutation check: mergePeople without inWholeWorkspace -> job-scope.test.ts "a merge and its undo" failed
    mergePeople: merges
      ? (ctx, survivorId, mergedId, reason) => {
          const merge = () => merges.mergePeople(ctx, survivorId, mergedId, reason);
          return ctx.reach ? merge() : inWholeWorkspace(ctx.tx, merge);
        }
      : notWired,
    unmergePeople: merges
      ? (ctx, mergeId, reason) => {
          const unmerge = () => merges.unmergePeople(ctx, mergeId, reason);
          return ctx.reach ? unmerge() : inWholeWorkspace(ctx.tx, unmerge);
        }
      : notWired,
    correctName: merging
      ? correctNameUseCase({
          storeFor: candidateStore,
          authorize,
          ...reach,
          audit: (ctx, personId, reason) =>
            merging.audit.record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              { action: 'candidate.renamed', subject: { type: 'candidate', id: personId }, note: reason },
            ),
        })
      : notWired,
    correctEmail: merging
      ? correctEmailUseCase({
          storeFor: candidateStore,
          authorize,
          ...reach,
          audit: (ctx, personId) =>
            merging.audit.record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              { action: 'candidate.email_corrected', subject: { type: 'candidate', id: personId } },
            ),
        })
      : notWired,
    ...(merging?.candidateJob
      ? notesUseCases({
          storeFor: noteStore,
          authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
          candidateJob: merging.candidateJob,
          // The note id and the job id, never the text (AGENTS.md 1.2).
          audit: (ctx, action, note) =>
            merging.audit.record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              {
                action,
                subject: { type: 'candidate_note', id: note.id },
                after: { jobId: note.jobId, candidateId: note.candidateId },
              },
            ),
          newId: () => uuidv7(),
          now,
        })
      : { listNotes: notWired, addNote: notWired, deleteNote: notWired }),
    approveErasure: merging
      ? async (ctx, candidateId) => {
          await workspaces.authorize(ctx, 'candidate.erase');
          return approveErasure(
            ctx.tx,
            ctx.workspaceId,
            candidateId,
            { type: 'user', id: ctx.userId },
            merging.audit,
            now(),
          );
        }
      : notWired,
    erasureProgress: async (ctx, candidateId) => {
      await workspaces.authorize(ctx, 'candidate.erase');
      return readErasureProgress(ctx.tx, ctx.workspaceId, candidateId);
    },
  };
}

/**
 * Reads a person as the system, in a worker job's workspace-scoped transaction with no member (the evidence module's
 * `ApplicationReceived.v1` handler, AIV-P1-076): the workspace filter here, row-level security below it.
 */
export const readPersonAsSystem = async (tx: Tx, workspaceId: string, personId: string) => {
  const store = candidateStore(tx);
  const person = await store.getPerson(workspaceId, personId);
  return (
    person && {
      ...person,
      unnamed: person.displayName === UNNAMED_APPLICANT,
      identifierEmails: await store.identifierEmails(workspaceId, personId),
    }
  );
};

/**
 * Whether a person may still be emailed, as the system reads it for a scheduled email's send-time check (AIV-P2-075):
 * still on file, and no request to delete their data they have not withdrawn (AIV-P2-090, AIV-P5-086). Not
 * authorised itself.
 */
export async function contactableAsSystem(tx: Tx, workspaceId: string, personId: string): Promise<boolean> {
  const [onFile] = await tx
    .select({ id: personTable.id })
    .from(personTable)
    .where(and(eq(personTable.workspaceId, workspaceId), eq(personTable.id, personId)));
  const [asked] = await tx
    .select({ id: deletionRequest.id })
    .from(deletionRequest)
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.candidateId, personId), notWithdrawn));
  return !!onFile && !asked;
}

/**
 * The person an account's link leads to now (AIV-P3-012), following duplicate merges (AIV-P1-018), as the system reads it
 * for the candidate's own list. `linkedAt` is when the link's consent was given. Null when the record was then merged with
 * someone it has since been split from: which of the two linked it is not recorded, so the link leads to neither
 * (AIV-P3-013). Not authorised itself.
 */
// shortcut: whoever linked during a wrong merge, the surviving person included, or within a minute after its undo, loses
// sight of that one application, also when the two are merged again later; record
// the person each arrival matched, as intake's `restore` notes, to give it back.
export async function survivingPersonAsSystem(
  tx: Tx,
  workspaceId: string,
  personId: string,
  linkedAt: Date,
): Promise<string | null> {
  const store = candidateStore(tx);
  if (await store.splitSince(workspaceId, personId, linkedAt)) return null;
  let id = personId;
  for (let hops = 0; hops < 20; hops++) {
    const next = (await store.getPerson(workspaceId, id))?.mergedIntoId;
    if (!next) return id;
    id = next;
  }
  throw new Error('merge chain too long');
}

/** Whether the record is still there: an erased person's id leads nowhere. Not authorised itself. */
/**
 * Whether the record is still there, holding its row until the transaction ends (AIV-P5-061): an erasure of this person
 * waits for what is being written about them, then removes it.
 */
export const holdPersonAsSystem = async (tx: Tx, workspaceId: string, personId: string): Promise<boolean> =>
  candidateStore(tx).holdPerson(workspaceId, personId);

/**
 * Lapses each unconfirmed request whose link has run out and removes its correction text (AIV-P5-061), one account a
 * transaction, under that account's RLS. The worker's daily pass.
 */
export function createPrivacyLapse(config: {
  db: Db;
  now?: () => Date;
  /** One account's lapse failed: the app logs it, ids only. The others still run; this one is tried again tomorrow. */
  onError: (requestId: string, error: unknown) => void;
}) {
  const now = config.now ?? (() => new Date());
  return async (): Promise<{ lapsed: number; failed: number }> => {
    const due = await config.db.transaction((tx) => duePrivacyLapses(tx, now()));
    const done = { lapsed: 0, failed: 0 };
    for (const { id, accountId } of due)
      try {
        const lapsed = await withCandidateAccount(config.db, accountId, async (tx) => {
          // A new link sent meanwhile keeps the request, and its text.
          if (!(await lapsePrivacyRequest(tx, id, now()))) return false;
          await takeText(tx, accountId, id);
          return true;
        });
        if (lapsed) done.lapsed++;
      } catch (error) {
        done.failed++;
        config.onError(id, error);
      }
    return done;
  };
}

/**
 * Every record that is now the same person as `personId`: who they were merged into, then each record merged into that
 * one while the merge stands. As the system reads it for what a candidate switched off (AIV-P2-193). Not authorised itself.
 */
export async function personRecordsAsSystem(tx: Tx, workspaceId: string, personId: string): Promise<string[]> {
  const store = candidateStore(tx);
  let survivor = personId;
  for (let hops = 0; hops < 20; hops++) {
    const next = (await store.getPerson(workspaceId, survivor))?.mergedIntoId;
    if (!next) break;
    survivor = next;
  }
  return throughMerges(store, workspaceId, survivor, async (id) => [id]);
}

/**
 * Whether `email` (a verified one) is an email identifier of the person or of a record merged into them, as the system
 * reads it for a candidate account's link (AIV-P1-409): a match only, never the emails. Not authorised itself.
 */
export async function personHasEmailAsSystem(tx: Tx, workspaceId: string, personId: string, email: string) {
  const store = candidateStore(tx);
  const emails = await throughMerges(store, workspaceId, personId, (id) => store.identifierEmails(workspaceId, id));
  return isEmailOnFile(emails, email);
}

/**
 * The address on file an evidence request goes to (the first of `contactEmails`), as the system reads it to email a
 * candidate account's link code there (AIV-P1-409); null when there is none. Never shown to the candidate.
 */
export async function addressOnFileAsSystem(tx: Tx, workspaceId: string, personId: string): Promise<string | null> {
  const store = candidateStore(tx);
  const [first] = await throughMerges(
    store,
    workspaceId,
    personId,
    async (id) => (await store.getPerson(workspaceId, id))?.emails ?? [],
  );
  return first ?? null;
}

/**
 * Names a still-unnamed person from their CV, as the system, in the worker's transaction (AIV-P1-090). Never overwrites a
 * name: false when the person is already named. The caller audits it.
 */
export const nameUnnamedPerson = (tx: Tx, workspaceId: string, personId: string, name: string) =>
  candidateStore(tx).nameUnnamed(workspaceId, personId, name);

/** `recordCvContact` over the worker's transaction (AIV-P1-025): the CV's contact on the record, never as identifiers. */
export function createContactRecorder() {
  return (tx: Tx, workspaceId: string, personId: string, contact: { emails: string[]; phones: string[] }) =>
    recordCvContact(candidateStore(tx), workspaceId, personId, contact);
}

/**
 * Display names and emails by person id, unauthorised: the job's audit trail export names people with it after
 * `audit.export` on that job (AIV-P2-133), and apps wire it into `createIntake`, whose
 * `listApplicationsForJob` and sheet import duplicate check (AIV-P1-172) pass that job's applicants alone (AIV-P1-086). Workspace filter here, row-level security below.
 */
export const displayNamesInWorkspace = (tx: Tx, workspaceId: string, personIds: string[]) =>
  candidateStore(tx).displayNames(workspaceId, personIds);

/**
 * Every named person's display name in the workspace, as the system reads it: only to leave them out of an evidence
 * search (AIV-P1-162) or redact them from what a model is asked (ADR-006 point 7), never shown or logged.
 */
// shortcut: reads every person per search; a names-only query or a cache when a workspace passes a few thousand people.
export const workspaceNamesAsSystem = async (tx: Tx, workspaceId: string) =>
  (await namedPeopleAsSystem(tx, workspaceId)).map((p) => p.displayName);

/** The same people with their ids: the evidence search leaves out anyone not named yet (AIV-P1-794). */
export const namedPeopleAsSystem = async (tx: Tx, workspaceId: string) =>
  (await candidateStore(tx).listPeople(workspaceId)).filter((p) => p.displayName !== UNNAMED_APPLICANT);

/**
 * The candidate's own request to delete their data, through the signed link in an email (AIV-P2-090), in a transaction
 * scoped to the link's workspace (`withWorkspace`): one per candidate, audited as `candidate.deletion_requested` by the
 * candidate, last. `already` records nothing more; a closed request (AIV-P5-086) is replaced by the new
 * one. The caller has verified the link's signature.
 */
export async function recordDeletionRequest(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  audit: Pick<AuditContract, 'record'>,
  now: Date,
  /** How the candidate asked, as the audit entry's note. */
  via: 'signed link' | 'candidate site' = 'signed link',
): Promise<'recorded' | 'already'> {
  const recorded = await candidateStore(tx).recordDeletionRequest({
    id: uuidv7(),
    workspaceId,
    candidateId,
    requestedAt: now,
  });
  if (!recorded) return 'already';
  await audit.record(
    { tx, workspaceId, actor: { type: 'candidate', id: candidateId } },
    { action: 'candidate.deletion_requested', subject: { type: 'candidate', id: candidateId }, note: via },
  );
  return 'recorded';
}

/**
 * Marks the person's deletion request as one of an account deletion's (AIV-P5-018), so the operator queue counts its
 * workspaces together. Call it in the transaction that records the request, after `recordDeletionRequest` and before
 * `approveErasure`, whose audit entry stays last. A request already marked keeps its id, which is returned.
 */
export async function groupDeletionRequest(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  accountRequestId: string = uuidv7(),
): Promise<string> {
  const [row] = await tx
    .update(deletionRequest)
    .set({ accountRequestId: sql`coalesce(${deletionRequest.accountRequestId}, ${accountRequestId}::uuid)` })
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.candidateId, candidateId)))
    .returning({ accountRequestId: deletionRequest.accountRequestId });
  return row?.accountRequestId ?? accountRequestId;
}

/**
 * Opening a verified "Delete my data" link (AIV-P1-408), in a transaction scoped to the link's workspace: issues a
 * one-time code for the caller to email to `to`, the candidate's address on file, in the same transaction, so a code is
 * stored only with its email queued. `pending` while a code is live (mail scanners open links too), `locked` after five
 * wrong codes, `already` once a request is recorded, `unknown` when no address is on file. Nothing is recorded here.
 */
export async function openDeletionConfirmation(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  now: Date,
): Promise<{ status: 'issued'; code: string; to: string } | { status: 'pending' | 'locked' | 'already' | 'unknown' }> {
  const store = deletionStore(tx, workspaceId, candidateId);
  if (await store.requested()) return { status: 'already' };
  const to = (await candidateStore(tx).getPerson(workspaceId, candidateId))?.emails[0];
  if (!to) return { status: 'unknown' };
  const open = onOpen(await store.lock(), now);
  if (open !== 'issue') return { status: open };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await store.save(issued(deletionCodeHash(workspaceId, candidateId, code), now));
  return { status: 'issued', code, to };
}

/**
 * The candidate's code from that email (AIV-P1-408), in a transaction scoped to the link's workspace: the right code
 * records the deletion request through `recordDeletionRequest` (audited last) and is used up; a wrong one is counted.
 */
export async function confirmDeletion(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  code: string,
  audit: Pick<AuditContract, 'record'>,
  now: Date,
): Promise<'recorded' | 'already' | 'wrong' | 'expired' | 'locked'> {
  const store = deletionStore(tx, workspaceId, candidateId);
  const check = checkCode(await store.lock(), deletionCodeHash(workspaceId, candidateId, code), now);
  if (check.update) await store.update(check.update);
  if (check.outcome !== 'right') return check.outcome;
  await store.remove();
  return recordDeletionRequest(tx, workspaceId, candidateId, audit, now);
}

/** One deletion request for the operator queue (AIV-P1-404): opaque ids and times only, never a name or contact. */
export type QueuedDeletion = {
  requestId: string;
  /** Shared by the requests one "Delete my account and data" recorded (AIV-P5-018); null when asked in one workspace. */
  accountRequestId: string | null;
  requestedAt: Date;
  status: (typeof deletionRequest.status.enumValues)[number];
  /** How a `closed` request ended without an erasure (AIV-P5-086); null otherwise. */
  closedAs: ClosedAs | null;
  handledBy: string | null;
  /** When the erasure finished, or an operator closed the request. */
  completedAt: Date | null;
  /** A person approved its erasure (AIV-P1-406): an operator can no longer mark it. */
  approved: boolean;
  /** Approved, and still not finished an hour after it last started (AIV-P5-085): an operator may run it again. */
  stuck: boolean;
};

type ClosedAs = (typeof deletionRequest.closedAs.enumValues)[number];
const operatedRequestSchema = z.strictObject({ operatorId: z.uuid(), workspaceId: z.uuid(), requestId: z.uuid() });
export type OperatedRequest = z.input<typeof operatedRequestSchema>;
const markDeletionSchema = operatedRequestSchema.extend({
  status: z.enum(['open', 'in_progress', 'done']),
  reason: auditReasonSchema,
});
export type MarkDeletionInput = z.input<typeof markDeletionSchema>;
const closeDeletionSchema = operatedRequestSchema.extend({
  as: z.enum(deletionRequest.closedAs.enumValues),
  reason: auditReasonSchema,
});
export type CloseDeletionInput = z.input<typeof closeDeletionSchema>;

const oneRequest = (workspaceId: string, requestId: string) =>
  and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, requestId));
/** The request under a row lock, so two operators act on it one after the other. */
const lockedRequest = async (tx: Tx, workspaceId: string, requestId: string) =>
  (await tx.select().from(deletionRequest).where(oneRequest(workspaceId, requestId)).for('update'))[0];
const requestSubject = (requestId: string) => ({ type: 'deletion_request', id: requestId });

/**
 * The operator console's deletion request queue (AIV-P1-404), each workspace read and written in its own
 * `withWorkspace(<it>)` as the app role (ADR-012 point 6). No member context and no role check: only
 * server/operator.ts, behind platformOperator(), may call it.
 */
export function createDeletionQueue(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  now: () => Date = () => new Date(),
  /** Tells a workspace's admins of a correction sent to them (AIV-P5-061); the console passes it. */
  bell?: CorrectionBell,
) {
  /** Both logs' entries for a request a person set a status on, the workspace's last with the reason as its note. */
  async function auditMark(
    tx: Tx,
    { operatorId, workspaceId, requestId, reason }: OperatedRequest & { reason: string },
    request: typeof deletionRequest.$inferSelect,
    after: { status: string; closedAs?: ClosedAs },
  ) {
    const action = 'candidate.deletion_request_marked';
    const before = { status: request.status };
    // No note: this log is append-only, and the operator's words can name the person (ADR-025).
    await audit.recordPlatform(
      { actorId: operatorId, action, subject: requestSubject(requestId), before, after: { ...after, workspaceId } },
      tx,
    );
    await audit.record(
      { tx, workspaceId, actor: { type: 'operator', id: operatorId } },
      {
        action,
        subject: { type: 'candidate', id: request.candidateId },
        note: reason,
        before,
        after: { ...after, requestId },
      },
    );
  }

  return {
    // AIV-P5-061: the correction requests in the same queue.
    ...privacyRequestQueue((work) => db.transaction(work), audit, now, bell),

    listDeletionRequests: (workspaceId: string): Promise<QueuedDeletion[]> =>
      withWorkspace(db, workspaceId, async (tx) => {
        const rows = await tx
          .select({
            requestId: deletionRequest.id,
            accountRequestId: deletionRequest.accountRequestId,
            requestedAt: deletionRequest.requestedAt,
            status: deletionRequest.status,
            closedAs: deletionRequest.closedAs,
            handledBy: deletionRequest.handledBy,
            handledAt: deletionRequest.handledAt,
            approvedAt: deletionRequest.approvedAt,
            erasedAt: deletionRequest.erasedAt,
            erasureRerunAt: deletionRequest.erasureRerunAt,
          })
          .from(deletionRequest)
          .where(eq(deletionRequest.workspaceId, workspaceId));
        return rows.map(({ handledAt, approvedAt, erasedAt, erasureRerunAt, ...row }) => {
          // Approved means the erasure is running, whatever an operator said before. Marked done with nothing erased
          // (possible before AIV-P5-086) is still open: only the erasure's own report reads done.
          const unapproved = row.status === 'done' ? 'open' : row.status;
          const status = erasedAt ? 'done' : approvedAt ? 'in_progress' : unapproved;
          return {
            ...row,
            status,
            completedAt: erasedAt ?? (status === 'closed' ? handledAt : null),
            approved: approvedAt !== null,
            stuck: erasureStuck({ approvedAt, erasedAt, erasureRerunAt }, now()),
          };
        });
      }),

    /**
     * A person approves the request from the console (AIV-P5-086): the platform entry, then `approveErasure`, whose
     * workspace entry stays last. `already` approved or `closed` writes nothing.
     */
    async approveDeletionRequest(input: OperatedRequest): Promise<'approved' | 'already' | 'closed'> {
      const { operatorId, workspaceId, requestId } = operatedRequestSchema.parse(input);
      return withWorkspace(db, workspaceId, async (tx) => {
        const request = await lockedRequest(tx, workspaceId, requestId);
        if (!request || request.status === 'closed') return 'closed';
        if (request.approvedAt) return 'already';
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: 'candidate.erasure_approved',
            subject: requestSubject(requestId),
            after: { workspaceId },
          },
          tx,
        );
        await approveErasure(tx, workspaceId, request.candidateId, { type: 'operator', id: operatorId }, audit, now());
        return 'approved';
      });
    },

    /** Runs a stuck erasure again (AIV-P5-085), audited in both logs; `running` writes nothing. */
    async rerunErasure(input: OperatedRequest): Promise<'started' | 'running'> {
      const { operatorId, workspaceId, requestId } = operatedRequestSchema.parse(input);
      return withWorkspace(db, workspaceId, async (tx) => {
        const request = await lockedRequest(tx, workspaceId, requestId);
        if (!request || !erasureStuck(request, now())) return 'running';
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: 'candidate.erasure_rerun',
            subject: requestSubject(requestId),
            after: { workspaceId },
          },
          tx,
        );
        await rerunErasure(tx, request, { type: 'operator', id: operatorId }, audit, now());
        return 'started';
      });
    },

    /**
     * Closes an unapproved request that needs no erasure from here (AIV-P5-086). The reason is kept in the workspace's
     * deletable note only, never on the request.
     */
    async closeDeletionRequest(input: CloseDeletionInput): Promise<void> {
      const { as, ...by } = closeDeletionSchema.parse(input);
      const { operatorId, workspaceId, requestId } = by;
      await withWorkspace(db, workspaceId, async (tx) => {
        const request = await lockedRequest(tx, workspaceId, requestId);
        if (!request || request.approvedAt || request.status === 'closed')
          throw new Error('deletion request not open to change');
        await tx
          .update(deletionRequest)
          .set({ status: 'closed', closedAs: as, handledBy: operatorId, handledAt: now(), reason: null })
          .where(oneRequest(workspaceId, requestId));
        await auditMark(tx, by, request, { status: 'closed', closedAs: as });
      });
    },

    /**
     * Sets where an unapproved request stands, audited in both logs in the same transaction. Nothing is written for
     * `erasing` (an approved request is done only when the erasure says so) and for `not_erased` ("done" here would hide
     * that all of the person's data is still there).
     */
    async markDeletionRequest(input: MarkDeletionInput): Promise<'marked' | 'erasing' | 'not_erased'> {
      const { status, ...by } = markDeletionSchema.parse(input);
      const { operatorId, workspaceId, requestId, reason } = by;
      return withWorkspace(db, workspaceId, async (tx) => {
        const request = await lockedRequest(tx, workspaceId, requestId);
        // Gone, erased or closed: there is nothing left to say about it.
        if (!request || request.erasedAt || request.status === 'closed')
          throw new Error('deletion request not open to change');
        if (request.approvedAt) return 'erasing';
        if (status === 'done') return 'not_erased';
        await tx
          .update(deletionRequest)
          .set({ status, handledBy: operatorId, handledAt: now(), reason })
          .where(oneRequest(workspaceId, requestId));
        await auditMark(tx, by, request, { status });
        return 'marked';
      });
    },
  };
}
export type DeletionQueue = ReturnType<typeof createDeletionQueue>;
