import type { Tx } from '@credalent/db/client';
import { nearDueAt, supportMinutesBetween } from '../domain/clock.ts';
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Questions } from '../application/candidate.ts';
import type { AnswerStore, Index, ProblemStore, Store } from '../application/ports.ts';
import {
  FIXED_FOR_DAYS,
  PAGE_SIZE,
  QUEUE_FILTERS,
  requestNumber,
  type Owner,
  type QueueFilter,
  type SupportRequest,
} from '../domain/request.ts';
import {
  candidateMessage,
  candidateRequest,
  message,
  problem,
  problemFollower,
  problemFollowerIndex,
  request,
  requestIndex,
  savedAnswer,
} from './schema.ts';

type Row = Omit<typeof request.$inferSelect, 'workspaceId'> & { workspaceId?: string; accountId?: string };

const toRequest = (row: Row): SupportRequest => ({
  id: row.id,
  workspaceId: row.workspaceId ?? null,
  number: requestNumber(row.number),
  // SAFETY: a candidate's account id never leaves the module: only its last three characters (ADR-028 point 3).
  askerUserId: row.accountId ? null : row.askerUserId,
  candidate: row.accountId ? { ending: row.accountId.slice(-3) } : null,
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

/**
 * One owner's requests in `tx`, a transaction scoped to that workspace or candidate account; the owner filter here and
 * row-level security are the two layers (ADR-005, ADR-009). The candidate tables hold the same columns but for the owner,
 * so they stand in for the member tables' types below.
 */
export function supportStore(tx: Tx, owner: Owner): Store {
  const candidate = 'accountId' in owner;
  const requests = (candidate ? candidateRequest : request) as typeof request;
  const messages = (candidate ? candidateMessage : message) as typeof message;
  const ownerKey = (candidate ? 'accountId' : 'workspaceId') as 'workspaceId';
  const ownerId = candidate ? owner.accountId : owner.workspaceId;
  // Both tables of each pair have the owner column the key names.
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const ownerOf = (table: unknown) => (table as Record<string, typeof request.workspaceId>)[ownerKey]!;
  const ofOwner = () => eq(ownerOf(requests), ownerId);
  const ofRequest = (id: string) => and(ofOwner(), eq(requests.id, id));
  const ofMessages = (requestId: string) => and(eq(ownerOf(messages), ownerId), eq(messages.requestId, requestId));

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
      .values({
        requestId: row.id,
        ...(candidate ? { candidateAccountId: ownerId } : { workspaceId: ownerId }),
        ...values,
      })
      .onConflictDoUpdate({ target: requestIndex.requestId, set: values });
    return toRequest(row);
  }

  return {
    async insert({ text, ...values }) {
      const [row] = await tx
        .insert(requests)
        .values({
          ...values,
          [ownerKey]: ownerId,
          body: text,
          updatedAt: values.createdAt,
        } as typeof request.$inferInsert)
        .onConflictDoNothing({
          target: candidate
            ? [ownerOf(requests), requests.requestKey]
            : [ownerOf(requests), requests.askerUserId, requests.requestKey],
        })
        .returning();
      return row ? indexed(row) : null;
    },
    async findByKey(askerUserId, requestKey) {
      const [row] = await tx
        .select()
        .from(requests)
        .where(and(ofOwner(), eq(requests.askerUserId, askerUserId), eq(requests.requestKey, requestKey)));
      return row ? toRequest(row) : null;
    },
    async find(requestId, lock) {
      const query = tx.select().from(requests).where(ofRequest(requestId));
      const [row] = lock ? await query.for('update') : await query;
      return row ? toRequest(row) : null;
    },
    async update(requestId, { textRemovedAt, teamReply, ...patch }) {
      const [row] = await tx
        .update(requests)
        .set({
          ...patch,
          ...(patch.status && { fixedAt: patch.status === 'fixed' ? patch.updatedAt : null }),
          ...(textRemovedAt && { title: null, body: null }),
          ...(teamReply && { teamReplies: sql`${requests.teamReplies} + 1` }),
        })
        .where(ofRequest(requestId))
        .returning();
      if (!row) throw new Error('No support request to update');
      return indexed(row);
    },
    async take(requestId, operatorId) {
      const [row] = await tx
        .update(requests)
        .set({ assigneeUserId: operatorId })
        .where(and(ofRequest(requestId), isNull(requests.assigneeUserId)))
        .returning();
      return row ? indexed(row) : null;
    },
    async closeFixed(requestId, fixedBefore, at) {
      const [row] = await tx
        .update(requests)
        .set({ status: 'closed', waiting: false, fixedAt: null, closedAt: at, updatedAt: at })
        .where(and(ofRequest(requestId), eq(requests.status, 'fixed'), lt(requests.fixedAt, fixedBefore)))
        .returning();
      if (row) await indexed(row);
      return !!row;
    },
    async list(askerUserId, page) {
      const where = and(ofOwner(), askerUserId ? eq(requests.askerUserId, askerUserId) : undefined);
      const rows = await tx
        .select()
        .from(requests)
        .where(where)
        .orderBy(desc(requests.updatedAt), desc(requests.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);
      const [found] = await tx.select({ total: count() }).from(requests).where(where);
      return { requests: rows.map(toRequest), total: found?.total ?? 0 };
    },
    async openOf(askerUserId) {
      const rows = await tx
        .select()
        .from(requests)
        .where(and(ofOwner(), eq(requests.askerUserId, askerUserId), ne(requests.status, 'closed')))
        .orderBy(asc(requests.createdAt), asc(requests.id));
      return rows.map(toRequest);
    },
    async search(number, words, limit) {
      const rows = await tx
        .select()
        .from(requests)
        .where(
          and(
            ofOwner(),
            or(
              number === null ? undefined : eq(requests.number, number),
              sql`strpos(lower(${requests.title}), lower(${words})) > 0`,
            ),
          ),
        )
        .orderBy(
          // The one with that number first, so this owner's limit never drops it.
          ...(number === null ? [] : [sql`${requests.number} = ${number} desc`]),
          sql`${requests.status} in ('fixed', 'closed')`,
          desc(requests.updatedAt),
          desc(requests.id),
        )
        .limit(limit);
      return rows.map(toRequest);
    },
    async messages(requestId, audience) {
      const rows = await tx
        .select()
        .from(messages)
        // A team note is never returned to a workspace member (ADR-028 point 5).
        .where(and(ofMessages(requestId), audience === 'member' ? ne(messages.kind, 'note') : undefined))
        .orderBy(asc(messages.createdAt), asc(messages.id));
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
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            ofMessages(requestId),
            authorUserId ? eq(messages.authorUserId, authorUserId) : undefined,
            eq(messages.key, key),
          ),
        );
      return row?.id ?? null;
    },
    async insertMessage({ text, ...values }) {
      await tx.insert(messages).values({ ...values, [ownerKey]: ownerId, body: text } as typeof message.$inferInsert);
    },
    async removeMessage(requestId, messageId, at) {
      const one = and(ofMessages(requestId), eq(messages.id, messageId), ne(messages.kind, 'note'));
      const [found] = await tx.select({ removedAt: messages.removedAt }).from(messages).where(one);
      if (!found) return null;
      if (found.removedAt) return false;
      await tx.update(messages).set({ body: null, removedAt: at }).where(one);
      return true;
    },
    async delete(requestId) {
      // Its messages go with it (on delete cascade).
      const gone = await tx.delete(requests).where(ofRequest(requestId)).returning({ id: requests.id });
      await tx.delete(requestIndex).where(eq(requestIndex.requestId, requestId));
      return gone.length > 0;
    },
    // Following is a member's: under an account's scope the tenant policy refuses these three.
    async follow(problemId, userId, at) {
      const added = await tx
        .insert(problemFollower)
        .values({ workspaceId: ownerId, problemId, userId, createdAt: at })
        .onConflictDoNothing()
        .returning({ userId: problemFollower.userId });
      await tx.insert(problemFollowerIndex).values({ workspaceId: ownerId, problemId }).onConflictDoNothing();
      return added.length > 0;
    },
    async followed(userId) {
      const rows = await tx
        .select({ problemId: problemFollower.problemId })
        .from(problemFollower)
        .where(and(eq(problemFollower.workspaceId, ownerId), eq(problemFollower.userId, userId)));
      return rows.map((r) => r.problemId);
    },
    async takeFollowers(problemId) {
      const rows = await tx
        .delete(problemFollower)
        .where(and(eq(problemFollower.workspaceId, ownerId), eq(problemFollower.problemId, problemId)))
        .returning({ userId: problemFollower.userId });
      await tx
        .delete(problemFollowerIndex)
        .where(and(eq(problemFollowerIndex.workspaceId, ownerId), eq(problemFollowerIndex.problemId, problemId)));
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

/** The candidate-only reads and writes beside the store; the account filter and row-level security, as above. */
export function candidateQuestions(tx: Tx, accountId: string): Questions {
  const mine = eq(candidateRequest.accountId, accountId);
  return {
    async lock() {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`support.candidate:${accountId}`}, 0))`);
    },
    async askedSince(since) {
      const rows = await tx
        .select({ at: candidateRequest.createdAt })
        .from(candidateRequest)
        .where(and(mine, gt(candidateRequest.createdAt, since)))
        .orderBy(asc(candidateRequest.createdAt));
      return rows.map((r) => r.at);
    },
    list: () =>
      tx
        .select({ id: candidateRequest.id, text: candidateRequest.body, createdAt: candidateRequest.createdAt })
        .from(candidateRequest)
        .where(mine)
        .orderBy(desc(candidateRequest.createdAt), desc(candidateRequest.id)),
    async erase() {
      // Their messages go with them (on delete cascade).
      await tx.delete(candidateRequest).where(mine);
      await tx.delete(requestIndex).where(eq(requestIndex.candidateAccountId, accountId));
    },
  };
}

const open = inArray(requestIndex.status, ['received', 'working']);
const solved = inArray(requestIndex.status, ['fixed', 'closed']);
const inFilter = (filter: QueueFilter, operatorId: string): SQL | undefined =>
  filter === 'solved'
    ? solved
    : and(
        open,
        {
          all: undefined,
          new: eq(requestIndex.status, 'received'),
          mine: eq(requestIndex.assigneeUserId, operatorId),
          waiting: eq(requestIndex.waiting, true),
        }[filter],
      );
const ids = {
  requestId: requestIndex.requestId,
  workspaceId: requestIndex.workspaceId,
  accountId: requestIndex.candidateAccountId,
};
const rowsWithOwner = (rows: { requestId: string; workspaceId: string | null; accountId: string | null }[]) =>
  rows.map(({ requestId, workspaceId, accountId }) => ({
    requestId,
    // The check constraint holds exactly one of the two.
    owner: (workspaceId ? { workspaceId } : { accountId }) as Owner,
  }));

/** Runs a read in a transaction of its own, with no workspace set (composition.ts). */
export type Unscoped = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

/** The platform index: a platform table, so no workspace scope, and no request text in it. */
export function supportIndex(run: Unscoped): Index {
  return {
    ownerOf: (requestId) =>
      run(async (tx) => {
        const rows = await tx.select(ids).from(requestIndex).where(eq(requestIndex.requestId, requestId));
        return rowsWithOwner(rows)[0]?.owner ?? null;
      }),
    queue: (filter, operatorId, page, workspaceId) =>
      run(async (tx) => {
        // SAFETY: mutation check: made this `undefined` -> "a company's requests are its own only" failed
        const company = workspaceId ? eq(requestIndex.workspaceId, workspaceId) : undefined;
        const rows = await tx
          .select(ids)
          .from(requestIndex)
          .where(and(company, inFilter(filter, operatorId)))
          // The team's turn first, unanswered before answered; the earlier due time has less support time left.
          // Solved ones: the latest first.
          .orderBy(
            ...(filter === 'solved'
              ? [sql`coalesce(${requestIndex.closedAt}, ${requestIndex.fixedAt}) desc`]
              : [asc(requestIndex.waiting), sql`${requestIndex.firstAnsweredAt} is not null`, asc(requestIndex.dueAt)]),
            asc(requestIndex.requestId),
          )
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE);
        const counted = QUEUE_FILTERS.map(
          (f) => [f, sql<number>`count(*) filter (where ${inFilter(f, operatorId)})`.mapWith(Number)] as const,
        );
        const [counts] = await tx.select(Object.fromEntries(counted)).from(requestIndex).where(company);
        return { rows: rowsWithOwner(rows), counts: counts as Record<QueueFilter, number> };
      }),
    open: () =>
      run(async (tx) => {
        const rows = await tx
          .select({
            requestId: requestIndex.requestId,
            workspaceId: requestIndex.workspaceId,
            status: requestIndex.status,
            assigneeUserId: requestIndex.assigneeUserId,
            createdAt: requestIndex.createdAt,
            dueAt: requestIndex.dueAt,
            firstAnsweredAt: requestIndex.firstAnsweredAt,
          })
          .from(requestIndex)
          .where(open)
          .orderBy(asc(requestIndex.createdAt), asc(requestIndex.requestId));
        return rows.map(({ status, ...row }) => ({
          ...row,
          fresh: status === 'received',
          nearDueAt: nearDueAt(row.createdAt, row.dueAt),
        }));
      }),
    owners: () =>
      run(async (tx) => {
        const rows = await tx
          .selectDistinct({ workspaceId: requestIndex.workspaceId, accountId: requestIndex.candidateAccountId })
          .from(requestIndex);
        return rowsWithOwner(rows.map((row) => ({ ...row, requestId: '' }))).map((row) => row.owner);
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
    heldBy: (userId) =>
      run(async (tx) =>
        rowsWithOwner(
          await tx
            .select(ids)
            .from(requestIndex)
            .where(and(open, eq(requestIndex.assigneeUserId, userId)))
            .orderBy(asc(requestIndex.createdAt), asc(requestIndex.requestId)),
        ),
      ),
    ofProblem: (problemId) =>
      run(async (tx) =>
        rowsWithOwner(
          await tx
            .select(ids)
            .from(requestIndex)
            .where(eq(requestIndex.problemId, problemId))
            .orderBy(asc(requestIndex.createdAt)),
        ),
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
    since: (from) =>
      run(async (tx) => {
        const rows = await tx
          .select({
            createdAt: requestIndex.createdAt,
            dueAt: requestIndex.dueAt,
            firstAnsweredAt: requestIndex.firstAnsweredAt,
            closedAt: requestIndex.closedAt,
            teamReplies: requestIndex.teamReplies,
            rating: requestIndex.rating,
            ratedAt: requestIndex.ratedAt,
            workspaceId: requestIndex.workspaceId,
            assigneeUserId: requestIndex.assigneeUserId,
          })
          .from(requestIndex)
          .where(gte(requestIndex.createdAt, from))
          .orderBy(asc(requestIndex.createdAt));
        return rows.map((row) => ({
          ...row,
          answerMinutes: row.firstAnsweredAt && supportMinutesBetween(row.createdAt, row.firstAnsweredAt),
        }));
      }),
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
      run(async (tx) =>
        rowsWithOwner(
          await tx
            .select(ids)
            .from(requestIndex)
            .where(and(eq(requestIndex.status, 'closed'), lt(requestIndex.closedAt, cutoff))),
        ),
      ),
    fixedBefore: (cutoff) =>
      run(async (tx) =>
        rowsWithOwner(
          await tx
            .select(ids)
            .from(requestIndex)
            .where(and(eq(requestIndex.status, 'fixed'), lt(requestIndex.fixedAt, cutoff))),
        ),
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
