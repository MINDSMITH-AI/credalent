// Erasing a person across modules (AIV-P1-406, ADR-002): the approval that starts it, the job that runs each module's
// participant once per request, and the progress kept with the request. Opaque ids and counts only, never a value.
import type { Actor, AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { AlreadyHandled, PermanentFailure, type ErasureParticipant, type Handler } from '@credalent/db/consumer';
import { enqueue } from '@credalent/db/outbox';
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { PersonErasedV1, PersonErasureRequestedV1, type ErasureProgress } from '../contracts/index.ts';
import { eraseCorrectionTasks } from './privacyRequests.ts';
import {
  deletionConfirmation,
  deletionRequest,
  erasureProgress,
  inbox,
  merge,
  note,
  outbox,
  person,
  personIdentifier,
} from './schema.ts';

const count = async (rows: Promise<unknown[]>) => (await rows).length;

type Payload = { requestId: string; personId: string; workspaceId: string };
/** Who approves: a member, an operator or the candidate themselves, never the system (AGENTS.md 1.5). */
type Approver = Extract<Actor, { id: string }>;

const requestOf = (tx: Tx, workspaceId: string, candidateId: string) =>
  tx
    .select()
    .from(deletionRequest)
    .where(
      and(
        eq(deletionRequest.workspaceId, workspaceId),
        eq(deletionRequest.candidateId, candidateId),
        // SAFETY: a closed request is never approved (AIV-P5-086); deletion_request_closed_check holds it too.
        ne(deletionRequest.status, 'closed'),
      ),
    );

/**
 * Every record of the person (AIV-P1-406): up their merges to the record they are part of now, then that record and
 * every record merged into it, through chains (at most 20 steps each way, as `survivingPersonAsSystem` follows them).
 * A request asked through a merged-away record so reaches the data its merge moved. The asked id is always included.
 */
async function recordsOf(tx: Tx, workspaceId: string, candidateId: string): Promise<string[]> {
  const rows = await tx.execute<{ id: string }>(sql`
    with recursive up (id, merged_into_id, depth) as (
      select id, merged_into_id, 0 from candidates.person where workspace_id = ${workspaceId} and id = ${candidateId}
      union all
      select p.id, p.merged_into_id, up.depth + 1 from candidates.person p join up on p.id = up.merged_into_id
        where p.workspace_id = ${workspaceId} and up.depth < 20
    ), down (id, depth) as (
      select id, 0 from up where merged_into_id is null
      union all
      select p.id, down.depth + 1 from candidates.person p join down on p.merged_into_id = down.id
        where p.workspace_id = ${workspaceId} and down.depth < 20
    )
    select distinct id from down`);
  return [...new Set([candidateId, ...rows.map((r) => r.id)])];
}

/**
 * A person approves the candidate's deletion request (AIV-P1-406), in a transaction scoped to its workspace: the request
 * is marked approved, `PersonErasureRequested.v1` is written (once per request), and `candidate.erasure_approved` is
 * audited last. Not authorised itself: the contract's `approveErasure` checks `candidate.erase`; the operator console
 * (#1219) and the candidate site (#162) call it with their own policy and the approver as actor.
 */
export async function approveErasure(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  approver: Approver,
  audit: Pick<AuditContract, 'record'>,
  now: Date,
): Promise<'approved' | 'already' | 'not_requested'> {
  const [request] = await requestOf(tx, workspaceId, candidateId).for('update');
  if (!request) return 'not_requested';
  if (request.approvedAt) return 'already';
  await tx
    .update(deletionRequest)
    .set({ approvedAt: now, approvedBy: approver.id, personIds: await recordsOf(tx, workspaceId, candidateId) })
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, request.id)));
  await enqueue(tx, outbox, PersonErasureRequestedV1, {
    workspaceId,
    payload: { requestId: request.id, personId: candidateId, workspaceId },
    dedupeKey: `erasure:${request.id}`,
    occurredAt: now,
  });
  await audit.record(
    { tx, workspaceId, actor: approver },
    {
      action: 'candidate.erasure_approved',
      subject: { type: 'candidate', id: candidateId },
      after: { requestId: request.id },
    },
  );
  return 'approved';
}

/** Longer than a message's 10 deliveries take (minutes), so an erasure still running is not offered again. */
const STUCK_AFTER_MS = 60 * 60_000;

type Approval = Pick<typeof deletionRequest.$inferSelect, 'approvedAt' | 'erasedAt' | 'erasureRerunAt'>;

/** Approved, not finished, and nothing has started it in the last hour (AIV-P5-085). */
export const erasureStuck = ({ approvedAt, erasedAt, erasureRerunAt }: Approval, now: Date): boolean =>
  !!approvedAt && !erasedAt && now.getTime() - (erasureRerunAt ?? approvedAt).getTime() >= STUCK_AFTER_MS;

/**
 * Sends an approved request's `PersonErasureRequested.v1` once more (AIV-P5-085), under the caller's lock on it: the
 * participants that reported skip it, the others run. Audited last. Not authorised itself.
 */
export async function rerunErasure(
  tx: Tx,
  { id, workspaceId, candidateId }: Pick<typeof deletionRequest.$inferSelect, 'id' | 'workspaceId' | 'candidateId'>,
  operator: Approver,
  audit: Pick<AuditContract, 'record'>,
  now: Date,
): Promise<void> {
  await tx
    .update(deletionRequest)
    .set({ erasureRerunAt: now })
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, id)));
  await enqueue(tx, outbox, PersonErasureRequestedV1, {
    workspaceId,
    payload: { requestId: id, personId: candidateId, workspaceId },
    dedupeKey: `erasure:${id}:${now.toISOString()}`,
    occurredAt: now,
  });
  await audit.record(
    { tx, workspaceId, actor: operator },
    { action: 'candidate.erasure_rerun', subject: { type: 'candidate', id: candidateId }, after: { requestId: id } },
  );
}

/** Where the candidate's deletion request stands (AIV-P1-406), or null when there is none. Not authorised itself. */
export async function readErasureProgress(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
): Promise<ErasureProgress | null> {
  const [request] = await requestOf(tx, workspaceId, candidateId);
  if (!request) return null;
  const participants = await tx
    .select({
      participant: erasureProgress.participant,
      counts: erasureProgress.counts,
      erasedAt: erasureProgress.erasedAt,
    })
    .from(erasureProgress)
    .where(and(eq(erasureProgress.workspaceId, workspaceId), eq(erasureProgress.requestId, request.id)))
    .orderBy(asc(erasureProgress.erasedAt), asc(erasureProgress.participant));
  return {
    requestId: request.id,
    status: request.erasedAt ? 'done' : request.approvedAt ? 'erasing' : 'requested',
    requestedAt: request.requestedAt,
    approvedAt: request.approvedAt,
    erasedAt: request.erasedAt,
    participants,
  };
}

/**
 * The candidates module's own participant: the person, their identifiers, team notes, merges and any open deletion
 * code. The deletion request itself stays: it records what was asked and when it was done, by opaque id only. The job
 * runs it once per record of the person (`recordsOf`), as every participant.
 */
export const candidatesErasure: ErasureParticipant = {
  name: 'candidates',
  async erase(tx, workspaceId, personId, completed) {
    const merges = await count(
      tx
        .delete(merge)
        .where(
          and(eq(merge.workspaceId, workspaceId), or(eq(merge.survivorId, personId), eq(merge.mergedId, personId))),
        )
        .returning({ id: merge.id }),
    );
    const notes = await count(
      tx
        .delete(note)
        .where(and(eq(note.workspaceId, workspaceId), eq(note.candidateId, personId)))
        .returning({ id: note.id }),
    );
    const identifiers = await count(
      tx
        .delete(personIdentifier)
        .where(and(eq(personIdentifier.workspaceId, workspaceId), eq(personIdentifier.personId, personId)))
        .returning({ id: personIdentifier.personId }),
    );
    await tx
      .delete(deletionConfirmation)
      .where(and(eq(deletionConfirmation.workspaceId, workspaceId), eq(deletionConfirmation.candidateId, personId)));
    // The request stays, but the operator's words on it can name the person; a handled one still needs a reason.
    await tx
      .update(deletionRequest)
      .set({ reason: 'Removed on request' })
      .where(
        and(
          eq(deletionRequest.workspaceId, workspaceId),
          eq(deletionRequest.candidateId, personId),
          isNotNull(deletionRequest.reason),
        ),
      );
    const persons = await count(
      tx
        .delete(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)))
        .returning({ id: person.id }),
    );
    // AIV-P5-061: a correction's description, and its wait on this workspace. After the person: the delete above waits
    // for an identity check holding their row, so the task that check wrote is seen here.
    // SAFETY: mutation check: removed this call -> "erasing the person removes the correction task" failed
    const corrections = await eraseCorrectionTasks(tx, workspaceId, personId, completed);
    return {
      person: persons,
      person_identifier: identifiers,
      note: notes,
      merge: merges,
      correction_task: corrections,
    };
  },
};

/**
 * Records one participant's report in its erasure transaction, under a lock on the request so two reports never both
 * miss being the last: the request is done once every registered participant reported. A second report of the same
 * participant throws `AlreadyHandled`, rolling its erasure's transaction back, so it never audits twice.
 */
async function report(
  tx: Tx,
  { requestId, personId, workspaceId }: Payload,
  participant: string,
  counts: Record<string, number>,
  registered: readonly string[],
  now: Date,
) {
  await tx
    .select({ id: deletionRequest.id })
    .from(deletionRequest)
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, requestId)))
    .for('update');
  const inserted = await tx
    .insert(erasureProgress)
    .values({ workspaceId, requestId, participant, counts, erasedAt: now })
    .onConflictDoNothing()
    .returning({ participant: erasureProgress.participant });
  if (!inserted.length) throw new AlreadyHandled();
  const [{ reported } = { reported: 0 }] = await tx
    .select({ reported: sql<number>`count(*)::int` })
    .from(erasureProgress)
    .where(
      and(
        eq(erasureProgress.workspaceId, workspaceId),
        eq(erasureProgress.requestId, requestId),
        inArray(erasureProgress.participant, [...registered]),
      ),
    );
  const done = reported === registered.length;
  if (done)
    await tx
      .update(deletionRequest)
      .set({ erasedAt: now })
      .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, requestId)));
  await enqueue(tx, outbox, PersonErasedV1, {
    workspaceId,
    payload: { requestId, personId, participant },
    dedupeKey: `erased:${requestId}:${participant}`,
    occurredAt: now,
  });
  return done;
}

/**
 * The erasure job (AIV-P1-406): one handler per registered participant on `PersonErasureRequested.v1`, each with its own
 * inbox row, so a participant that fails is retried alone and the others are not repeated (AIV-P0-015). Each checks the
 * request was approved by a person, skips a participant that already reported (idempotent on the request), waits for the
 * participants it runs `after`, then erases in one transaction, records its report, and audits `candidate.erased` last
 * (then `candidate.erasure_completed` when it was the last participant to report).
 * Register them in `participants` order: one that others wait for comes first.
 */
// A participant still failing after 10 deliveries (MAX_DELIVERIES) dead-letters the message and the request stays
// `erasing`, until an operator runs it again from the privacy queue (`rerunErasure`).
export function createErasureHandlers({
  participants,
  audit,
  now,
}: {
  participants: readonly ErasureParticipant[];
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  now: () => Date;
}): Handler<Payload>[] {
  const registered = participants.map((p) => p.name);
  return participants.map((participant) => ({
    event: PersonErasureRequestedV1,
    inbox,
    consumer: `candidates.erasure.${participant.name}`,
    // A candidate's right does not wait for the customer's state (AIV-P2-037).
    whilePaused: async () => true,
    async run(steps, payload, envelope) {
      const { requestId, personId, workspaceId } = payload;
      if (workspaceId !== envelope.workspaceId) throw new PermanentFailure('workspace_mismatch');
      const state = await steps.read(async (tx) => {
        const [request] = await tx
          .select()
          .from(deletionRequest)
          .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.id, requestId)));
        const done = await tx
          .select({ participant: erasureProgress.participant })
          .from(erasureProgress)
          .where(and(eq(erasureProgress.workspaceId, workspaceId), eq(erasureProgress.requestId, requestId)));
        return { request, reported: new Set(done.map((d) => d.participant)) };
      });
      // SAFETY: nothing is erased for a request no person approved, nor for another person than it names (AGENTS.md 1.5).
      if (!state.request?.approvedAt || state.request.candidateId !== personId)
        throw new PermanentFailure('not_approved');
      if (state.reported.has(participant.name)) return;
      const waiting = (participant.after ?? []).filter((name) => !state.reported.has(name));
      // Retried with back-off until those report; their rows tell this participant what to delete.
      if (waiting.length) throw new Error(`erasure ${participant.name} waits for ${waiting.join(', ')}`);
      // Every record of the person, fixed at approval (merged records included); a request from before has only the one.
      const records = state.request.personIds ?? [personId];
      for (const id of records) await participant.prepare?.(steps.read, workspaceId, id);
      await steps.write(async (tx) => {
        const counts: Record<string, number> = {};
        // Requests this erasure ended (AIV-P5-061).
        const completed: string[] = [];
        for (const id of records)
          for (const [table, n] of Object.entries(await participant.erase(tx, workspaceId, id, completed)))
            counts[table] = (counts[table] ?? 0) + n;
        const done = await report(tx, payload, participant.name, counts, registered, now());
        await audit.record(
          { tx, workspaceId, actor: { type: 'system' } },
          {
            action: 'candidate.erased',
            subject: { type: 'candidate', id: personId },
            after: {
              requestId,
              participant: participant.name,
              rows: Object.values(counts).reduce((a, b) => a + b, 0),
            },
          },
        );
        // The last participant's report ends the request (AIV-P3-014): when, by request id only, never what went.
        if (done)
          await audit.record(
            { tx, workspaceId, actor: { type: 'system' } },
            {
              action: 'candidate.erasure_completed',
              subject: { type: 'candidate', id: personId },
              after: { requestId },
            },
          );
        for (const id of completed)
          await audit.recordPlatform(
            {
              actorId: id,
              action: 'privacy.completed',
              subject: { type: 'privacy_request', id },
              after: { status: 'done' },
            },
            tx,
          );
      });
    },
  }));
}
