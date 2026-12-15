// Erasing a person across modules (AIV-P1-406, ADR-002): the approval that starts it, the job that runs each module's
// participant once per request, and the progress kept with the request. Opaque ids and counts only, never a value.
import type { Actor, AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { AlreadyHandled, PermanentFailure, type ErasureParticipant, type Handler } from '@credalent/db/consumer';
import { enqueue } from '@credalent/db/outbox';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { PersonErasedV1, PersonErasureRequestedV1, type ErasureProgress } from '../contracts/index.ts';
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
export type Approver = Extract<Actor, { id: string }>;

const requestOf = (tx: Tx, workspaceId: string, candidateId: string) =>
  tx
    .select()
    .from(deletionRequest)
    .where(and(eq(deletionRequest.workspaceId, workspaceId), eq(deletionRequest.candidateId, candidateId)));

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
    .set({ approvedAt: now, approvedBy: approver.id })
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
 * code. The deletion request itself stays: it records what was asked and when it was done, by opaque id only.
 */
// shortcut: takes the records merged straight into the person, not a chain of merges; follow `merged_into_id` to the end
// when a workspace merges records that were merged already.
export const candidatesErasure: ErasureParticipant = {
  name: 'candidates',
  async erase(tx, workspaceId, personId) {
    const people = [
      personId,
      ...(
        await tx
          .select({ id: person.id })
          .from(person)
          .where(and(eq(person.workspaceId, workspaceId), eq(person.mergedIntoId, personId)))
      ).map((p) => p.id),
    ];
    const merges = await count(
      tx
        .delete(merge)
        .where(
          and(
            eq(merge.workspaceId, workspaceId),
            or(inArray(merge.survivorId, people), inArray(merge.mergedId, people)),
          ),
        )
        .returning({ id: merge.id }),
    );
    const notes = await count(
      tx
        .delete(note)
        .where(and(eq(note.workspaceId, workspaceId), inArray(note.candidateId, people)))
        .returning({ id: note.id }),
    );
    const identifiers = await count(
      tx
        .delete(personIdentifier)
        .where(and(eq(personIdentifier.workspaceId, workspaceId), inArray(personIdentifier.personId, people)))
        .returning({ id: personIdentifier.personId }),
    );
    await tx
      .delete(deletionConfirmation)
      .where(and(eq(deletionConfirmation.workspaceId, workspaceId), inArray(deletionConfirmation.candidateId, people)));
    const persons = await count(
      tx
        .delete(person)
        .where(and(eq(person.workspaceId, workspaceId), inArray(person.id, people)))
        .returning({ id: person.id }),
    );
    return { person: persons, person_identifier: identifiers, note: notes, merge: merges };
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
export function createErasureHandlers({
  participants,
  audit,
  now,
}: {
  participants: readonly ErasureParticipant[];
  audit: Pick<AuditContract, 'record'>;
  now: () => Date;
}): Handler<Payload>[] {
  const registered = participants.map((p) => p.name);
  return participants.map((participant) => ({
    event: PersonErasureRequestedV1,
    inbox,
    consumer: `candidates.erasure.${participant.name}`,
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
      await participant.prepare?.(steps.read, workspaceId, personId);
      await steps.write(async (tx) => {
        const counts = await participant.erase(tx, workspaceId, personId);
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
      });
    },
  }));
}
