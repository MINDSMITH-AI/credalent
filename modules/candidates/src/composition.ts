// Builds the candidates module for an app (ADR-002: only apps import this).
import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
// Not the @credalent/db index: it also exports the migrator, which does not resolve inside a Next.js bundle.
import { asWholeWorkspace } from '@credalent/db/with-workspace';
import type { PeopleInReach } from './application/reach.ts';
import { enqueue } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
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
import { candidateStore, deletionStore, noteStore } from './infrastructure/repository.ts';
import { approveErasure, readErasureProgress } from './infrastructure/erasure.ts';
import { deletionRequest, outbox, person as personTable } from './infrastructure/schema.ts';

export { approveErasure, candidatesErasure as personErasure, createErasureHandlers } from './infrastructure/erasure.ts';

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
          merges.merge(ctx, survivorId, mergedId, { reason, automatic: true }),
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
    mergePeople: merges?.mergePeople ?? notWired,
    unmergePeople: merges?.unmergePeople ?? notWired,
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
 * still on file, and no request to delete their data (AIV-P2-090; erasure itself is AIV-P3-014). Not authorised itself.
 */
export async function contactableAsSystem(tx: Tx, workspaceId: string, personId: string): Promise<boolean> {
  const [onFile] = await tx
    .select({ id: personTable.id })
    .from(personTable)
    .where(and(eq(personTable.workspaceId, workspaceId), eq(personTable.id, personId)));
  const [asked] = await tx
    .select({ id: deletionRequest.id })
    .from(deletionRequest)
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.candidateId, personId)));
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
 * Every named person's display name in the workspace, as the system reads it: only to redact them from a search query
 * before it is embedded (AIV-P1-162, ADR-006 point 7), never shown or logged.
 */
// shortcut: reads every person per search; a names-only query or a cache when a workspace passes a few thousand people.
export const workspaceNamesAsSystem = async (tx: Tx, workspaceId: string) =>
  (await candidateStore(tx).listPeople(workspaceId))
    .map((p) => p.displayName)
    .filter((name) => name !== UNNAMED_APPLICANT);

/**
 * The candidate's own request to delete their data, through the signed link in an email (AIV-P2-090), in a transaction
 * scoped to the link's workspace (`withWorkspace`): one per candidate, audited as `candidate.deletion_requested` by the
 * candidate, last. `already` records nothing more. The caller has verified the link's signature.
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
