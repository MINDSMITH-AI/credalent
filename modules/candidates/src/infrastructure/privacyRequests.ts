// "Export my data" and "Correct my data" (AIV-P5-061). The request is one platform row (opaque ids and times), a
// correction's text one row in each workspace that holds the candidate, under its row-level security. Every write ends
// with its audit entry. None of these check who calls: each app entry point does (AGENTS.md 1.3).
import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { scopeToWorkspace } from '@credalent/db/with-workspace';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import { and, asc, eq, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  privacyDue,
  privacyLapses,
  privacyTokenHash,
  statusAt,
  type PrivacyKind,
  type PrivacyStatus,
} from '../domain/privacyRequest.ts';
import { correctionTask, person, privacyRequest } from './schema.ts';

type Audit = Pick<AuditContract, 'record' | 'recordPlatform'>;
type Row = typeof privacyRequest.$inferSelect;
export type OpenPrivacyRequest = { id: string; status: PrivacyStatus; lapsesAt: Date };

const subject = (requestId: string) => ({ type: 'privacy_request', id: requestId });
/**
 * A candidate's own step, in the platform log. The actor is the request, never the account: the console names an actor
 * id it finds in identity, which would put the candidate's name in front of an operator (ADR-012 point 7).
 */
const byCandidate = (
  audit: Audit,
  tx: Tx,
  id: string,
  action: 'privacy.export_requested' | 'privacy.correct_requested' | 'privacy.identity_verified' | 'privacy.completed',
  status: PrivacyStatus,
) => audit.recordPlatform({ actorId: id, action, subject: subject(id), after: { status } }, tx);

/** The account's open request of this kind, if any; one that lapsed is marked so and no longer stands in the way. */
export async function openPrivacyRequest(
  tx: Tx,
  accountId: string,
  kind: PrivacyKind,
  now: Date,
): Promise<OpenPrivacyRequest | null> {
  const [row] = await tx
    .select({ id: privacyRequest.id, status: privacyRequest.status, lapsesAt: privacyRequest.lapsesAt })
    .from(privacyRequest)
    .where(
      and(
        eq(privacyRequest.accountId, accountId),
        eq(privacyRequest.kind, kind),
        notInArray(privacyRequest.status, ['done', 'lapsed']),
      ),
    )
    .for('update');
  if (!row) return null;
  if (statusAt(row.status, row.lapsesAt, now) !== 'lapsed') return row;
  await tx.update(privacyRequest).set({ status: 'lapsed' }).where(eq(privacyRequest.id, row.id));
  return null;
}

/** A new request waiting for the identity check. `send` queues the link's email; the audit entry stays last. */
export async function createPrivacyRequest(
  tx: Tx,
  input: { id: string; accountId: string; kind: PrivacyKind; workspaceIds: string[]; token: string },
  audit: Audit,
  now: Date,
  send: () => Promise<void>,
): Promise<void> {
  const { token, ...row } = input;
  await tx.insert(privacyRequest).values({
    ...row,
    status: 'waiting',
    tokenHash: privacyTokenHash(token),
    requestedAt: now,
    lapsesAt: privacyLapses(now),
  });
  await send();
  await byCandidate(audit, tx, row.id, `privacy.${row.kind}_requested`, 'waiting');
}

/** A new link for a request still waiting, when its email is asked for again: the earlier link stops working. */
export async function replacePrivacyToken(tx: Tx, requestId: string, token: string): Promise<void> {
  await tx
    .update(privacyRequest)
    .set({ tokenHash: privacyTokenHash(token) })
    .where(and(eq(privacyRequest.id, requestId), eq(privacyRequest.status, 'waiting')));
}

export type PrivacyLink = { state: 'ready' | 'used' | 'lapsed' | 'invalid'; kind?: PrivacyKind };

/** What a link's token opens. Reads only: a mail scanner's GET changes nothing. */
export async function readPrivacyLink(tx: Tx, token: string, now: Date): Promise<PrivacyLink> {
  const [row] = await tx
    .select({ kind: privacyRequest.kind, status: privacyRequest.status, lapsesAt: privacyRequest.lapsesAt })
    .from(privacyRequest)
    .where(eq(privacyRequest.tokenHash, privacyTokenHash(token)));
  if (!row) return { state: 'invalid' };
  const status = statusAt(row.status, row.lapsesAt, now);
  return { state: status === 'waiting' ? 'ready' : status === 'lapsed' ? 'lapsed' : 'used', kind: row.kind };
}

/** A workspace that holds the candidate, with the person record or records their account is linked to there. */
export type Holder = { workspaceId: string; candidateIds: string[] };

/**
 * The identity check: the link is used up in one conditional update, so it works once. `gather` reads who holds the
 * candidate now and, for a correction, the description, which goes into each of those workspaces, unsent.
 */
export async function confirmPrivacyRequest(
  tx: Tx,
  token: string,
  audit: Audit,
  now: Date,
  gather: (request: Pick<Row, 'id' | 'accountId' | 'kind'>) => Promise<{ holders: Holder[]; description?: string }>,
): Promise<PrivacyLink> {
  const [row] = await tx
    .update(privacyRequest)
    .set({ status: 'verified', verifiedAt: now })
    // SAFETY: mutation check: dropped the status filter -> "The identity check verifies the request once" failed
    .where(
      and(
        eq(privacyRequest.tokenHash, privacyTokenHash(token)),
        eq(privacyRequest.status, 'waiting'),
        sql`${privacyRequest.lapsesAt} > ${now.toISOString()}`,
      ),
    )
    .returning();
  if (!row) return readPrivacyLink(tx, token, now);
  const { holders, description } = await gather(row);
  if (description !== undefined)
    for (const { workspaceId, candidateIds } of holders) {
      await scopeToWorkspace(tx, workspaceId);
      await tx
        .insert(correctionTask)
        .values({ workspaceId, requestId: row.id, candidateIds, description, requestedAt: row.requestedAt });
    }
  // Nobody holds them any more: nothing is left to do, so it does not sit in the queue for ever.
  const status = holders.length ? 'verified' : 'done';
  await tx
    .update(privacyRequest)
    .set({ status, workspaceIds: holders.map((h) => h.workspaceId), ...(!holders.length && { completedAt: now }) })
    .where(eq(privacyRequest.id, row.id));
  await byCandidate(audit, tx, row.id, 'privacy.identity_verified', 'verified');
  if (!holders.length) await byCandidate(audit, tx, row.id, 'privacy.completed', 'done');
  return { state: 'ready', kind: row.kind };
}

/** One request as the console lists it: opaque ids, a count and times. Never the description (AGENTS.md 1.2). */
export type QueuedPrivacyRequest = {
  requestId: string;
  kind: PrivacyKind;
  /** The last three characters of the opaque account id. */
  ending: string;
  status: PrivacyStatus;
  requestedAt: Date;
  dueAt: Date;
  workspaces: number;
  completedAt: Date | null;
};

const operated = z.strictObject({ operatorId: z.uuid(), requestId: z.uuid() });
type Operated = z.input<typeof operated>;

const locked = async (tx: Tx, requestId: string) =>
  (await tx.select().from(privacyRequest).where(eq(privacyRequest.id, requestId)).for('update'))[0];

/**
 * The console's side (AIV-P5-061), part of the deletion request queue: only server/operator.ts, behind
 * platformOperator(), may call it.
 */
export function privacyRequestQueue(
  /** A transaction with no workspace set; each workspace's writes scope it themselves. */
  transaction: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>,
  audit: Audit,
  now: () => Date,
) {
  return {
    async listPrivacyRequests(): Promise<QueuedPrivacyRequest[]> {
      // shortcut: every request ever, unpaged, as the deletion queue reads; page in SQL when they reach the hundreds.
      const rows = await transaction((tx) => tx.select().from(privacyRequest));
      return rows.map((r) => ({
        requestId: r.id,
        kind: r.kind,
        ending: r.accountId.slice(-3),
        status: statusAt(r.status, r.lapsesAt, now()),
        requestedAt: r.requestedAt,
        dueAt: privacyDue(r.requestedAt),
        workspaces: r.workspaceIds.length,
        completedAt: r.completedAt,
      }));
    },

    /** "Send to the workspaces": each one's admins now see the description. `gone` when not waiting for this. */
    async sendPrivacyRequest(input: Operated): Promise<'sent' | 'gone'> {
      const { operatorId, requestId } = operated.parse(input);
      return transaction(async (tx) => {
        const request = await locked(tx, requestId);
        if (request?.kind !== 'correct' || request.status !== 'verified') return 'gone';
        const sent: { workspaceId: string; candidateId: string }[] = [];
        for (const workspaceId of request.workspaceIds) {
          await scopeToWorkspace(tx, workspaceId);
          const [task] = await tx
            .update(correctionTask)
            .set({ sentAt: now() })
            .where(and(eq(correctionTask.workspaceId, workspaceId), eq(correctionTask.requestId, requestId)))
            .returning({ candidateIds: correctionTask.candidateIds });
          if (task?.candidateIds[0]) sent.push({ workspaceId, candidateId: task.candidateIds[0] });
        }
        // Every workspace erased them since the identity check: nothing is left to do.
        const status = sent.length ? 'with_workspace' : 'done';
        await tx
          .update(privacyRequest)
          .set({ status, waitingIds: sent.map((s) => s.workspaceId), ...(!sent.length && { completedAt: now() }) })
          .where(eq(privacyRequest.id, requestId));
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: sent.length ? 'privacy.sent_to_workspace' : 'privacy.completed',
            subject: subject(requestId),
            after: { status },
          },
          tx,
        );
        for (const { workspaceId, candidateId } of sent) {
          await scopeToWorkspace(tx, workspaceId);
          await audit.record(
            { tx, workspaceId, actor: { type: 'operator', id: operatorId } },
            {
              action: 'privacy.sent_to_workspace',
              subject: { type: 'candidate', id: candidateId },
              after: { requestId },
            },
          );
        }
        return 'sent';
      });
    },

    /** "Prepare export": the request is "Preparing". Building and sending the file is AIV-P5-071 (#1391). */
    async preparePrivacyExport(input: Operated): Promise<'preparing' | 'gone'> {
      const { operatorId, requestId } = operated.parse(input);
      return transaction(async (tx) => {
        const request = await locked(tx, requestId);
        if (request?.kind !== 'export' || request.status !== 'verified') return 'gone';
        await tx.update(privacyRequest).set({ status: 'preparing' }).where(eq(privacyRequest.id, requestId));
        await audit.recordPlatform(
          {
            actorId: operatorId,
            action: 'privacy.export_preparing',
            subject: subject(requestId),
            after: { status: 'preparing' },
          },
          tx,
        );
        return 'preparing';
      });
    },
  };
}

export type CorrectionRequest = {
  requestId: string;
  candidateId: string;
  candidateName: string | null;
  description: string;
  requestedAt: Date;
  dueAt: Date;
};

export const correctionNoteSchema = z.string().trim().min(1).max(500);

/** A workspace's admins' side (AIV-P5-061): what was sent to this workspace and is not yet done, and marking it done. */
export function createCorrections(config: {
  authorize: (ctx: WorkspaceContext, action: Action) => Promise<void>;
  audit: Audit;
  /** The candidate's "your request is done" email, queued in the same transaction when the last workspace is done. */
  onCompleted: (tx: Tx, accountId: string, requestId: string) => Promise<void>;
  now?: () => Date;
}) {
  const { authorize, audit, onCompleted, now = () => new Date() } = config;
  return {
    async listCorrections(ctx: WorkspaceContext): Promise<CorrectionRequest[]> {
      await authorize(ctx, 'candidate.correct');
      const { workspaceId } = ctx;
      const rows = await ctx.tx
        .select({
          requestId: correctionTask.requestId,
          candidateIds: correctionTask.candidateIds,
          candidateName: person.displayName,
          description: correctionTask.description,
          requestedAt: correctionTask.requestedAt,
        })
        .from(correctionTask)
        // An account that was deleted takes its requests with it.
        .innerJoin(privacyRequest, eq(privacyRequest.id, correctionTask.requestId))
        .leftJoin(
          person,
          and(eq(person.workspaceId, workspaceId), sql`${person.id} = ${correctionTask.candidateIds}[1]`),
        )
        .where(
          and(
            eq(correctionTask.workspaceId, workspaceId),
            isNotNull(correctionTask.sentAt),
            isNull(correctionTask.doneAt),
          ),
        )
        .orderBy(asc(correctionTask.requestedAt), asc(correctionTask.requestId));
      return rows.map(({ candidateIds, ...r }) => ({
        ...r,
        candidateId: candidateIds[0] ?? '',
        dueAt: privacyDue(r.requestedAt),
      }));
    },

    /** The admin corrected the record. The note can name the person, so it is kept where erasure removes it (ADR-025). */
    async markCorrectionDone(ctx: WorkspaceContext, requestId: string, note: string): Promise<'done' | 'gone'> {
      await authorize(ctx, 'candidate.correct');
      const { tx, workspaceId, userId } = ctx;
      const reason = correctionNoteSchema.parse(note);
      const [task] = await tx
        .update(correctionTask)
        .set({ doneAt: now(), doneBy: userId })
        .where(
          and(
            eq(correctionTask.workspaceId, workspaceId),
            eq(correctionTask.requestId, requestId),
            isNotNull(correctionTask.sentAt),
            isNull(correctionTask.doneAt),
          ),
        )
        .returning({ candidateIds: correctionTask.candidateIds });
      const candidateId = task?.candidateIds[0];
      if (!candidateId) return 'gone';
      // One statement, so two workspaces finishing at once cannot both leave the other's id waiting.
      const left = sql`array_remove(${privacyRequest.waitingIds}, ${workspaceId}::uuid)`;
      const [request] = await tx
        .update(privacyRequest)
        .set({
          waitingIds: left,
          status: sql`case when cardinality(${left}) = 0 then 'done' else ${privacyRequest.status} end`,
          completedAt: sql`case when cardinality(${left}) = 0 then ${now().toISOString()}::timestamptz end`,
        })
        .where(and(eq(privacyRequest.id, requestId), eq(privacyRequest.status, 'with_workspace')))
        .returning({ status: privacyRequest.status, accountId: privacyRequest.accountId });
      if (request?.status === 'done') {
        await onCompleted(tx, request.accountId, requestId);
        await audit.recordPlatform(
          { actorId: userId, action: 'privacy.completed', subject: subject(requestId), after: { status: 'done' } },
          tx,
        );
      }
      await audit.record(
        { tx, workspaceId, actor: { type: 'user', id: userId } },
        {
          action: 'privacy.completed',
          subject: { type: 'candidate', id: candidateId },
          note: reason,
          after: { requestId },
        },
      );
      return 'done';
    },
  };
}
export type Corrections = ReturnType<typeof createCorrections>;

/**
 * Erasing a person (the candidates participant): their correction tasks go, and with them the description. A request
 * that was only waiting for this workspace is done: there is no record left to correct.
 */
export async function eraseCorrectionTasks(tx: Tx, workspaceId: string, personId: string): Promise<number> {
  const gone = await tx
    .delete(correctionTask)
    .where(
      and(eq(correctionTask.workspaceId, workspaceId), sql`${personId}::uuid = any(${correctionTask.candidateIds})`),
    )
    .returning({ requestId: correctionTask.requestId });
  for (const { requestId } of gone) {
    const left = sql`array_remove(${privacyRequest.waitingIds}, ${workspaceId}::uuid)`;
    const done = sql`${privacyRequest.status} = 'with_workspace' and cardinality(${left}) = 0`;
    await tx
      .update(privacyRequest)
      .set({
        workspaceIds: sql`array_remove(${privacyRequest.workspaceIds}, ${workspaceId}::uuid)`,
        waitingIds: left,
        status: sql`case when ${done} then 'done' else ${privacyRequest.status} end`,
        // The participant has no clock (ErasureParticipant).
        completedAt: sql`case when ${done} then now() else ${privacyRequest.completedAt} end`,
      })
      .where(eq(privacyRequest.id, requestId));
  }
  return gone.length;
}

/**
 * Deleting a candidate account (AIV-P3-014): its requests and every workspace's correction task, in the deletion's `tx`.
 */
export async function eraseAccountPrivacyRequests(tx: Tx, accountId: string): Promise<void> {
  const gone = await tx
    .delete(privacyRequest)
    .where(eq(privacyRequest.accountId, accountId))
    .returning({ id: privacyRequest.id, workspaceIds: privacyRequest.workspaceIds });
  for (const { id, workspaceIds } of gone)
    for (const workspaceId of workspaceIds) {
      await scopeToWorkspace(tx, workspaceId);
      await tx
        .delete(correctionTask)
        .where(and(eq(correctionTask.workspaceId, workspaceId), eq(correctionTask.requestId, id)));
    }
}
