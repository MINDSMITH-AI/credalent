// "Export my data" and "Correct my data" (AIV-P5-061). The request is one platform row (opaque ids and times), a
// correction's text one row in each workspace that holds the candidate, under its row-level security. Every write ends
// with its audit entry. None of these check who calls: each app entry point does (AGENTS.md 1.3).
import { auditReasonSchema, type AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { scopeToWorkspace } from '@credalent/db/with-workspace';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import { and, asc, eq, inArray, isNotNull, isNull, lte, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  privacyDue,
  privacyLapses,
  privacyTokenHash,
  statusAt,
  type PrivacyKind,
  type PrivacyStatus,
} from '../domain/privacyRequest.ts';
import { correctionTask, pendingCorrection, person, privacyRequest } from './schema.ts';

type Audit = Pick<AuditContract, 'record' | 'recordPlatform'>;
type Row = typeof privacyRequest.$inferSelect;
/** The bell's half (AIV-P5-061): who in a workspace is told a correction waits, and when it no longer does. */
export type CorrectionBell = {
  sent(tx: Tx, workspaceId: string, requestId: string, candidateId: string): Promise<void>;
  closed(tx: Tx, workspaceId: string, requestId: string): Promise<void>;
};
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
        notInArray(privacyRequest.status, ['done', 'lapsed', 'closed']),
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
export async function replacePrivacyToken(tx: Tx, requestId: string, token: string, now: Date): Promise<void> {
  await tx
    .update(privacyRequest)
    .set({ tokenHash: privacyTokenHash(token), lapsesAt: privacyLapses(now) })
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

/** The unconfirmed requests whose link has run out (AIV-P5-061). */
export const duePrivacyLapses = (tx: Tx, now: Date) =>
  tx
    .select({ id: privacyRequest.id, accountId: privacyRequest.accountId })
    .from(privacyRequest)
    .where(and(eq(privacyRequest.status, 'waiting'), lte(privacyRequest.lapsesAt, now)));

/** Marks it lapsed, unless a newer link or a confirmation got there first. */
export async function lapsePrivacyRequest(tx: Tx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(privacyRequest)
    .set({ status: 'lapsed' })
    .where(and(eq(privacyRequest.id, id), eq(privacyRequest.status, 'waiting'), lte(privacyRequest.lapsesAt, now)))
    .returning({ id: privacyRequest.id });
  return rows.length > 0;
}

/** A correction's text until its identity check, under the account's own policy; a newer one replaces it. */
export async function saveCorrectionText(tx: Tx, accountId: string, id: string, description: string): Promise<void> {
  await tx.delete(pendingCorrection).where(eq(pendingCorrection.accountId, accountId));
  await tx.insert(pendingCorrection).values({ id, accountId, description });
}

/** Removes the text and gives it back: at the check it goes to the workspaces, at a lapse nowhere. */
export async function takeCorrectionText(tx: Tx, accountId: string, id: string): Promise<string | undefined> {
  const [row] = await tx
    .delete(pendingCorrection)
    .where(and(eq(pendingCorrection.accountId, accountId), eq(pendingCorrection.id, id)))
    .returning({ description: pendingCorrection.description });
  return row?.description;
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
  /** The workspaces that have still to mark a correction done. */
  waitingWorkspaceIds: string[];
  /** When it was done or closed, or its unused link lapsed. */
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
  bell: CorrectionBell | undefined,
) {
  return {
    async listPrivacyRequests(): Promise<QueuedPrivacyRequest[]> {
      // shortcut: every request ever, unpaged, as the deletion queue reads; page in SQL when they reach the hundreds.
      const rows = await transaction((tx) => tx.select().from(privacyRequest));
      return rows.map((r) => {
        const status = statusAt(r.status, r.lapsesAt, now());
        return {
          requestId: r.id,
          kind: r.kind,
          ending: r.accountId.slice(-3),
          status,
          requestedAt: r.requestedAt,
          dueAt: privacyDue(r.requestedAt),
          workspaces: r.workspaceIds.length,
          waitingWorkspaceIds: r.waitingIds,
          completedAt: status === 'lapsed' ? r.lapsesAt : r.completedAt,
        };
      });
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
          if (!task) continue;
          for (const candidateId of task.candidateIds) sent.push({ workspaceId, candidateId });
          // Its admins learn of it in the same transaction (AIV-P2-179's bell, and its "needs you" email).
          await bell?.sent(tx, workspaceId, requestId, task.candidateIds[0] ?? '');
        }
        const waitingIds = [...new Set(sent.map((s) => s.workspaceId))];
        // Every workspace erased them since the identity check: nothing is left to do.
        const status = sent.length ? 'with_workspace' : 'done';
        await tx
          .update(privacyRequest)
          .set({ status, waitingIds, ...(!sent.length && { completedAt: now() }) })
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

    /**
     * Closes a correction no workspace will finish (a suspended one), as "Close request" closes a deletion: the open
     * tasks and their descriptions go, and the candidate is told nothing. The reason can name them, so it is kept only
     * in each workspace's deletable note (ADR-025).
     */
    async closePrivacyRequest(input: Operated & { reason: string }): Promise<'closed' | 'gone'> {
      const { reason, ...by } = input;
      const { operatorId, requestId } = operated.parse(by);
      const note = auditReasonSchema.parse(reason);
      return transaction(async (tx) => {
        const request = await locked(tx, requestId);
        if (request?.kind !== 'correct' || !['verified', 'with_workspace'].includes(request.status)) return 'gone';
        const gone: { workspaceId: string; candidateId: string }[] = [];
        for (const workspaceId of request.workspaceIds) {
          await scopeToWorkspace(tx, workspaceId);
          const [task] = await tx
            .delete(correctionTask)
            .where(
              and(
                eq(correctionTask.workspaceId, workspaceId),
                eq(correctionTask.requestId, requestId),
                isNull(correctionTask.doneAt),
              ),
            )
            .returning({ candidateIds: correctionTask.candidateIds });
          if (!task) continue;
          for (const candidateId of task.candidateIds) gone.push({ workspaceId, candidateId });
          await bell?.closed(tx, workspaceId, requestId);
        }
        await tx
          .update(privacyRequest)
          .set({ status: 'closed', waitingIds: [], completedAt: now() })
          .where(eq(privacyRequest.id, requestId));
        await audit.recordPlatform(
          { actorId: operatorId, action: 'privacy.closed', subject: subject(requestId), after: { status: 'closed' } },
          tx,
        );
        for (const { workspaceId, candidateId } of gone) {
          await scopeToWorkspace(tx, workspaceId);
          await audit.record(
            { tx, workspaceId, actor: { type: 'operator', id: operatorId } },
            { action: 'privacy.closed', subject: { type: 'candidate', id: candidateId }, note, after: { requestId } },
          );
        }
        return 'closed';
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
  /** Each record the candidate's account is linked to in this workspace. */
  records: { candidateId: string; name: string | null }[];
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
  bell?: CorrectionBell;
  now?: () => Date;
}) {
  const { authorize, audit, onCompleted, bell, now = () => new Date() } = config;
  return {
    async listCorrections(ctx: WorkspaceContext): Promise<CorrectionRequest[]> {
      await authorize(ctx, 'candidate.correct');
      const { workspaceId } = ctx;
      const rows = await ctx.tx
        .select({
          requestId: correctionTask.requestId,
          candidateIds: correctionTask.candidateIds,
          description: correctionTask.description,
          requestedAt: correctionTask.requestedAt,
        })
        .from(correctionTask)
        // An account that was deleted takes its requests with it.
        .innerJoin(privacyRequest, eq(privacyRequest.id, correctionTask.requestId))
        .where(
          and(
            eq(correctionTask.workspaceId, workspaceId),
            isNotNull(correctionTask.sentAt),
            isNull(correctionTask.doneAt),
          ),
        )
        .orderBy(asc(correctionTask.requestedAt), asc(correctionTask.requestId));
      const ids = rows.flatMap((r) => r.candidateIds);
      const people = ids.length
        ? await ctx.tx
            .select({ id: person.id, name: person.displayName })
            .from(person)
            .where(and(eq(person.workspaceId, workspaceId), inArray(person.id, ids)))
        : [];
      const names = new Map(people.map((p) => [p.id, p.name]));
      return rows.map(({ candidateIds, ...r }) => ({
        ...r,
        records: candidateIds.map((candidateId) => ({ candidateId, name: names.get(candidateId) ?? null })),
        dueAt: privacyDue(r.requestedAt),
      }));
    },

    /** The admin corrected the record. The note can name the person, so it is kept where erasure removes it (ADR-025). */
    async markCorrectionDone(ctx: WorkspaceContext, requestId: string, note: string): Promise<'done' | 'gone'> {
      await authorize(ctx, 'candidate.correct');
      const { tx, workspaceId, userId } = ctx;
      const reason = correctionNoteSchema.parse(note);
      // The request before the task, the order "send" and "close" lock in.
      await locked(tx, requestId);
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
      if (!task) return 'gone';
      await bell?.closed(tx, workspaceId, requestId);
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
      for (const candidateId of task.candidateIds)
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
 * Locks the requests of these tasks, in id order, before the tasks are touched: "mark done", "send" and "close" lock a
 * request and then its task, so the other order deadlocks with them.
 */
const lockRequestsOf = (tx: Tx, tasks: ReturnType<typeof and>) =>
  tx
    .select({ id: privacyRequest.id })
    .from(privacyRequest)
    .where(inArray(privacyRequest.id, tx.select({ id: correctionTask.requestId }).from(correctionTask).where(tasks)))
    .orderBy(asc(privacyRequest.id))
    .for('update');

/**
 * A workspace holds nothing more of a request: it no longer counts or is waited for. Whether that left a sent
 * correction with nobody to wait for, which then reads `end`.
 */
async function leaveRequest(tx: Tx, workspaceId: string, requestId: string, end: 'done' | 'closed'): Promise<boolean> {
  const left = sql`array_remove(${privacyRequest.waitingIds}, ${workspaceId}::uuid)`;
  const [before] = await tx
    .select({ status: privacyRequest.status })
    .from(privacyRequest)
    .where(eq(privacyRequest.id, requestId))
    .for('update');
  const over = sql`${privacyRequest.status} = 'with_workspace' and cardinality(${left}) = 0`;
  const [after] = await tx
    .update(privacyRequest)
    .set({
      workspaceIds: sql`array_remove(${privacyRequest.workspaceIds}, ${workspaceId}::uuid)`,
      waitingIds: left,
      status: sql`case when ${over} then ${end} else ${privacyRequest.status} end`,
      // Erasure participants have no clock (ErasureParticipant).
      completedAt: sql`case when ${over} then now() else ${privacyRequest.completedAt} end`,
    })
    .where(eq(privacyRequest.id, requestId))
    .returning({ status: privacyRequest.status });
  return before?.status === 'with_workspace' && after?.status === end;
}

/**
 * Erasing a person (the candidates participant): their id leaves their correction tasks, and a task with no record left
 * goes, with its description. A request only waiting for this workspace is then done: there is no record left to
 * correct, and its id goes in `completed` for the job to audit.
 */
export async function eraseCorrectionTasks(
  tx: Tx,
  workspaceId: string,
  personId: string,
  completed?: string[],
): Promise<number> {
  const here = and(
    eq(correctionTask.workspaceId, workspaceId),
    sql`${personId}::uuid = any(${correctionTask.candidateIds})`,
  );
  await lockRequestsOf(tx, here);
  const touched = await tx
    .update(correctionTask)
    .set({ candidateIds: sql`array_remove(${correctionTask.candidateIds}, ${personId}::uuid)` })
    .where(here)
    .returning({ requestId: correctionTask.requestId });
  const gone = await tx
    .delete(correctionTask)
    .where(and(eq(correctionTask.workspaceId, workspaceId), sql`cardinality(${correctionTask.candidateIds}) = 0`))
    .returning({ requestId: correctionTask.requestId });
  for (const { requestId } of gone)
    if (await leaveRequest(tx, workspaceId, requestId, 'done')) completed?.push(requestId);
  return touched.length;
}

/**
 * A synthetic workspace's people are cleared (the demo seed's reset): its tasks go, and a request waiting on it alone
 * reads `closed`, not done, since nobody corrected anything.
 */
export async function forgetWorkspaceCorrections(tx: Tx, workspaceId: string): Promise<void> {
  await lockRequestsOf(tx, eq(correctionTask.workspaceId, workspaceId));
  const gone = await tx
    .delete(correctionTask)
    .where(eq(correctionTask.workspaceId, workspaceId))
    .returning({ requestId: correctionTask.requestId });
  for (const { requestId } of gone) await leaveRequest(tx, workspaceId, requestId, 'closed');
}

/**
 * Deleting a candidate account (AIV-P3-014): its requests and every workspace's correction task, in the deletion's `tx`.
 */
export async function eraseAccountPrivacyRequests(tx: Tx, accountId: string): Promise<void> {
  const gone = await tx
    .delete(privacyRequest)
    .where(eq(privacyRequest.accountId, accountId))
    .returning({ id: privacyRequest.id, workspaceIds: privacyRequest.workspaceIds });
  // After the requests, as the identity check and the lapse pass lock them.
  // SAFETY: mutation check: removed this delete -> "deleting the account removes its privacy requests, tasks, description and emails" failed
  await tx.delete(pendingCorrection).where(eq(pendingCorrection.accountId, accountId));
  for (const { id, workspaceIds } of gone)
    for (const workspaceId of workspaceIds) {
      await scopeToWorkspace(tx, workspaceId);
      await tx
        .delete(correctionTask)
        .where(and(eq(correctionTask.workspaceId, workspaceId), eq(correctionTask.requestId, id)));
    }
}
