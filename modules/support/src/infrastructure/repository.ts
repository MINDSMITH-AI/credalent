import type { Tx } from '@credalent/db/client';
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AnswerStore, Index, ProblemStore, Store } from '../application/ports.ts';
import {
  FIXED_FOR_DAYS,
  PAGE_SIZE,
  QUEUE_FILTERS,
  requestNumber,
  type QueueFilter,
  type SupportRequest,
} from '../domain/request.ts';
import {
  message,
  problem,
  problemFollower,
  problemFollowerIndex,
  request,
  requestIndex,
  savedAnswer,
} from './schema.ts';

type Row = typeof request.$inferSelect;

const toRequest = (row: Row): SupportRequest => ({
  id: row.id,
  workspaceId: row.workspaceId,
  number: requestNumber(row.number),
  askerUserId: row.askerUserId,
  subject: row.subject,
  title: row.title,
  text: row.body,
  stuck: row.stuck,
  status: row.status,
  waiting: row.waiting,
  assigneeUserId: row.assigneeUserId,
  problemId: row.problemId,
  dueAt: row.dueAt,
  firstAnsweredAt: row.firstAnsweredAt,
  rating: row.rating,
  context: row.context,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  closedAt: row.closedAt,
  closesAt: row.fixedAt && new Date(row.fixedAt.getTime() + FIXED_FOR_DAYS * 86_400_000),
});

/** One workspace's requests in `tx`; the workspace filter here and row-level security are the two layers (ADR-005). */
export function supportStore(tx: Tx, workspaceId: string): Store {
  const ofRequest = (id: string) => and(eq(request.workspaceId, workspaceId), eq(request.id, id));
  const ofMessages = (requestId: string) => and(eq(message.workspaceId, workspaceId), eq(message.requestId, requestId));

  /** The request's row of the platform index, from the row just written. */
  async function indexed(row: Row): Promise<SupportRequest> {
    const values = {
      status: row.status,
      waiting: row.waiting,
      assigneeUserId: row.assigneeUserId,
      problemId: row.problemId,
      dueAt: row.dueAt,
      createdAt: row.createdAt,
      firstAnsweredAt: row.firstAnsweredAt,
      closedAt: row.closedAt,
      fixedAt: row.fixedAt,
      teamReplies: row.teamReplies,
      rating: row.rating,
      ratedAt: row.ratedAt,
    };
    await tx
      .insert(requestIndex)
      .values({ requestId: row.id, workspaceId: row.workspaceId, ...values })
      .onConflictDoUpdate({ target: requestIndex.requestId, set: values });
    return toRequest(row);
  }

  return {
    async insert({ text, ...values }) {
      const [row] = await tx
        .insert(request)
        .values({ ...values, workspaceId, body: text, updatedAt: values.createdAt })
        .onConflictDoNothing({ target: [request.workspaceId, request.askerUserId, request.requestKey] })
        .returning();
      return row ? indexed(row) : null;
    },
    async findByKey(askerUserId, requestKey) {
      const [row] = await tx
        .select()
        .from(request)
        .where(
          and(
            eq(request.workspaceId, workspaceId),
            eq(request.askerUserId, askerUserId),
            eq(request.requestKey, requestKey),
          ),
        );
      return row ? toRequest(row) : null;
    },
    async find(requestId, lock) {
      const query = tx.select().from(request).where(ofRequest(requestId));
      const [row] = lock ? await query.for('update') : await query;
      return row ? toRequest(row) : null;
    },
    async update(requestId, { textRemovedAt, teamReply, ...patch }) {
      const [row] = await tx
        .update(request)
        .set({
          ...patch,
          ...(patch.status && { fixedAt: patch.status === 'fixed' ? patch.updatedAt : null }),
          ...(textRemovedAt && { title: null, body: null }),
          ...(teamReply && { teamReplies: sql`${request.teamReplies} + 1` }),
        })
        .where(ofRequest(requestId))
        .returning();
      if (!row) throw new Error('No support request to update');
      return indexed(row);
    },
    async take(requestId, operatorId) {
      const [row] = await tx
        .update(request)
        .set({ assigneeUserId: operatorId })
        .where(and(ofRequest(requestId), isNull(request.assigneeUserId)))
        .returning();
      return row ? indexed(row) : null;
    },
    async closeFixed(requestId, fixedBefore, at) {
      const [row] = await tx
        .update(request)
        .set({ status: 'closed', waiting: false, fixedAt: null, closedAt: at, updatedAt: at })
        .where(and(ofRequest(requestId), eq(request.status, 'fixed'), lt(request.fixedAt, fixedBefore)))
        .returning();
      if (row) await indexed(row);
      return !!row;
    },
    async list(askerUserId, page) {
      const where = and(
        eq(request.workspaceId, workspaceId),
        askerUserId ? eq(request.askerUserId, askerUserId) : undefined,
      );
      const rows = await tx
        .select()
        .from(request)
        .where(where)
        .orderBy(desc(request.updatedAt), desc(request.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);
      const [found] = await tx.select({ total: count() }).from(request).where(where);
      return { requests: rows.map(toRequest), total: found?.total ?? 0 };
    },
    async messages(requestId, audience) {
      const rows = await tx
        .select()
        .from(message)
        // A team note is never returned to a workspace member (ADR-028 point 5).
        .where(and(ofMessages(requestId), audience === 'member' ? ne(message.kind, 'note') : undefined))
        .orderBy(asc(message.createdAt), asc(message.id));
      return rows.map((m) => ({
        id: m.id,
        kind: m.kind,
        authorUserId: m.authorUserId,
        text: m.body,
        createdAt: m.createdAt,
      }));
    },
    async findMessage(requestId, authorUserId, key) {
      const [row] = await tx
        .select({ id: message.id })
        .from(message)
        .where(
          and(
            ofMessages(requestId),
            authorUserId ? eq(message.authorUserId, authorUserId) : undefined,
            eq(message.key, key),
          ),
        );
      return row?.id ?? null;
    },
    async insertMessage({ text, ...values }) {
      await tx.insert(message).values({ ...values, workspaceId, body: text });
    },
    async removeMessage(requestId, messageId, at) {
      const one = and(ofMessages(requestId), eq(message.id, messageId), ne(message.kind, 'note'));
      const [found] = await tx.select({ removedAt: message.removedAt }).from(message).where(one);
      if (!found) return null;
      if (found.removedAt) return false;
      await tx.update(message).set({ body: null, removedAt: at }).where(one);
      return true;
    },
    async delete(requestId) {
      // Its messages go with it (on delete cascade).
      const gone = await tx.delete(request).where(ofRequest(requestId)).returning({ id: request.id });
      await tx.delete(requestIndex).where(eq(requestIndex.requestId, requestId));
      return gone.length > 0;
    },
    async follow(problemId, userId, at) {
      const added = await tx
        .insert(problemFollower)
        .values({ workspaceId, problemId, userId, createdAt: at })
        .onConflictDoNothing()
        .returning({ userId: problemFollower.userId });
      await tx.insert(problemFollowerIndex).values({ workspaceId, problemId }).onConflictDoNothing();
      return added.length > 0;
    },
    async followed(userId) {
      const rows = await tx
        .select({ problemId: problemFollower.problemId })
        .from(problemFollower)
        .where(and(eq(problemFollower.workspaceId, workspaceId), eq(problemFollower.userId, userId)));
      return rows.map((r) => r.problemId);
    },
    async takeFollowers(problemId) {
      const rows = await tx
        .delete(problemFollower)
        .where(and(eq(problemFollower.workspaceId, workspaceId), eq(problemFollower.problemId, problemId)))
        .returning({ userId: problemFollower.userId });
      await tx
        .delete(problemFollowerIndex)
        .where(and(eq(problemFollowerIndex.workspaceId, workspaceId), eq(problemFollowerIndex.problemId, problemId)));
      return rows.map((r) => r.userId);
    },
  };
}

/** Known problems and which workspaces still wait to hear of them: platform tables, no workspace scope. */
export function problemStore(tx: Tx): ProblemStore {
  const fields = {
    id: problem.id,
    title: problem.title,
    text: problem.body,
    subject: problem.subject,
    status: problem.status,
    startedAt: problem.startedAt,
  };
  return {
    async insert({ text, ...values }) {
      const added = await tx
        .insert(problem)
        .values({ ...values, body: text })
        .onConflictDoNothing()
        .returning({ id: problem.id });
      return added.length > 0;
    },
    async find(problemId, lock) {
      const query = tx.select(fields).from(problem).where(eq(problem.id, problemId));
      const [row] = lock ? await query.for(lock) : await query;
      return row ?? null;
    },
    current: () =>
      tx
        .select({ ...fields, pendingWorkspaces: count(problemFollowerIndex.workspaceId) })
        .from(problem)
        .leftJoin(problemFollowerIndex, eq(problemFollowerIndex.problemId, problem.id))
        .groupBy(problem.id)
        .having(or(eq(problem.status, 'open'), gt(count(problemFollowerIndex.workspaceId), 0)))
        .orderBy(asc(problem.startedAt), asc(problem.id)),
    async fix(problemId, at) {
      await tx.update(problem).set({ status: 'fixed', fixedAt: at }).where(eq(problem.id, problemId));
    },
    async pending(problemId) {
      const rows = await tx
        .select({ workspaceId: problemFollowerIndex.workspaceId })
        .from(problemFollowerIndex)
        .where(eq(problemFollowerIndex.problemId, problemId));
      return rows.map((r) => r.workspaceId);
    },
  };
}

const open = inArray(requestIndex.status, ['received', 'working']);
const inFilter = (filter: QueueFilter, operatorId: string): SQL | undefined =>
  and(
    open,
    {
      all: undefined,
      new: eq(requestIndex.status, 'received'),
      mine: eq(requestIndex.assigneeUserId, operatorId),
      waiting: eq(requestIndex.waiting, true),
    }[filter],
  );
const ids = { requestId: requestIndex.requestId, workspaceId: requestIndex.workspaceId };

/** Runs a read in a transaction of its own, with no workspace set (composition.ts). */
export type Unscoped = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

/** The platform index: a platform table, so no workspace scope, and no request text in it. */
export function supportIndex(run: Unscoped): Index {
  return {
    workspaceOf: (requestId) =>
      run(async (tx) => {
        const [row] = await tx.select(ids).from(requestIndex).where(eq(requestIndex.requestId, requestId));
        return row?.workspaceId ?? null;
      }),
    queue: (filter, operatorId, page) =>
      run(async (tx) => {
        const rows = await tx
          .select(ids)
          .from(requestIndex)
          .where(inFilter(filter, operatorId))
          // The team's turn first, unanswered before answered; the earlier due time has less support time left.
          .orderBy(
            asc(requestIndex.waiting),
            sql`${requestIndex.firstAnsweredAt} is not null`,
            asc(requestIndex.dueAt),
            asc(requestIndex.requestId),
          )
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE);
        const counted = QUEUE_FILTERS.map(
          (f) => [f, sql<number>`count(*) filter (where ${inFilter(f, operatorId)})`.mapWith(Number)] as const,
        );
        const [counts] = await tx.select(Object.fromEntries(counted)).from(requestIndex);
        return { rows, counts: counts as Record<QueueFilter, number> };
      }),
    openByAssignee: () =>
      run(async (tx) => {
        const rows = await tx
          .select({ assignee: requestIndex.assigneeUserId, total: count() })
          .from(requestIndex)
          .where(and(open, isNotNull(requestIndex.assigneeUserId)))
          .groupBy(requestIndex.assigneeUserId);
        return Object.fromEntries(rows.map((r) => [r.assignee as string, r.total]));
      }),
    ofProblem: (problemId) =>
      run((tx) =>
        tx
          .select(ids)
          .from(requestIndex)
          .where(eq(requestIndex.problemId, problemId))
          .orderBy(asc(requestIndex.createdAt)),
      ),
    problemCounts: () =>
      run(async (tx) => {
        const rows = await tx
          .select({ problemId: requestIndex.problemId, total: count() })
          .from(requestIndex)
          .where(and(ne(requestIndex.status, 'closed'), isNotNull(requestIndex.problemId)))
          .groupBy(requestIndex.problemId);
        return Object.fromEntries(rows.map((r) => [r.problemId as string, r.total]));
      }),
    today: (since) =>
      run((tx) =>
        tx
          .select({
            createdAt: requestIndex.createdAt,
            dueAt: requestIndex.dueAt,
            firstAnsweredAt: requestIndex.firstAnsweredAt,
            closedAt: requestIndex.closedAt,
            teamReplies: requestIndex.teamReplies,
            rating: requestIndex.rating,
            ratedAt: requestIndex.ratedAt,
          })
          .from(requestIndex)
          .where(
            or(
              gte(requestIndex.firstAnsweredAt, since),
              gte(requestIndex.closedAt, since),
              gte(requestIndex.ratedAt, since),
            ),
          ),
      ),
    workspaceFacts: (workspaceId, since) =>
      run(async (tx) => {
        const ofWorkspace = eq(requestIndex.workspaceId, workspaceId);
        const [month] = await tx
          .select({ total: count() })
          .from(requestIndex)
          .where(and(ofWorkspace, gte(requestIndex.createdAt, since)));
        const [rated] = await tx
          .select({ rating: requestIndex.rating })
          .from(requestIndex)
          .where(and(ofWorkspace, isNotNull(requestIndex.rating)))
          .orderBy(desc(requestIndex.ratedAt))
          .limit(1);
        return { requestsThisMonth: month?.total ?? 0, lastRating: rated?.rating ?? null };
      }),
    closedBefore: (cutoff) =>
      run((tx) =>
        tx
          .select(ids)
          .from(requestIndex)
          .where(and(eq(requestIndex.status, 'closed'), lt(requestIndex.closedAt, cutoff))),
      ),
    fixedBefore: (cutoff) =>
      run((tx) =>
        tx
          .select(ids)
          .from(requestIndex)
          .where(and(eq(requestIndex.status, 'fixed'), lt(requestIndex.fixedAt, cutoff))),
      ),
  };
}

export function answerStore(tx: Tx): AnswerStore {
  return {
    list: () =>
      tx
        .select({ id: savedAnswer.id, title: savedAnswer.title, text: savedAnswer.body })
        .from(savedAnswer)
        .orderBy(asc(savedAnswer.title), asc(savedAnswer.id)),
    async save({ id, title, text }, at) {
      await tx
        .insert(savedAnswer)
        .values({ id, title, body: text, createdAt: at, updatedAt: at })
        .onConflictDoUpdate({ target: savedAnswer.id, set: { title, body: text, updatedAt: at } });
    },
    async remove(id) {
      const rows = await tx.delete(savedAnswer).where(eq(savedAnswer.id, id)).returning({ id: savedAnswer.id });
      return rows.length > 0;
    },
  };
}
