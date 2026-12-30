// What the operator team does (AIV-P2-184, ADR-028 points 3 and 4). No member context and no role check: only code
// behind platformOperator() may call these. The index says which workspace a request is in; the request itself is read
// and written inside that workspace's own transaction. Each change is audited in both logs (ADR-012 point 8), last.
import type { AuditContract, NewEntry, PlatformAction, Values } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { log } from '@credalent/observability';
import { z } from 'zod';
import { gulfDayStart, gulfMonthStart, supportMinutesBetween, supportMinutesLeft } from '../domain/clock.ts';
import { figures } from '../domain/figures.ts';
import {
  createForCustomerSchema,
  dueAt,
  messageSchema,
  move,
  PAGE_SIZE,
  pageSchema,
  parse,
  problemAnswerKey,
  problemAnswerSchema,
  problemSchema,
  QUEUE_FILTERS,
  requestNumber,
  savedAnswerSchema,
  SupportError,
  teamReplySchema,
  type Owner,
  type SupportErrorCode,
  type SupportRequest,
} from '../domain/request.ts';
import type { AnswerStore, Index, IndexRow, ProblemStore, Store } from './ports.ts';

export type TeamReply = { workspaceId: string; requestId: string; askerUserId: string; messageId: string | null };

export type CandidateReply = { accountId: string; requestId: string; messageId: string };

export type ProblemFixed = { workspaceId: string; problemId: string; userIds: string[] };
/** An "answer all" that did not reach a request: why, or `failed`, which sending again may mend. */
export type Refused = { requestId: string; reason: SupportErrorCode | 'failed' };

export type ConsolePorts = {
  /** `work` in the owner's own scoped transaction: `withWorkspace`, or `withCandidateAccount`. */
  inOwner<T>(owner: Owner, work: (store: Store, tx: Tx) => Promise<T>): Promise<T>;
  index: Index;
  /**
   * The index and each owner's requests on a transaction the caller holds (AIV-P2-203), so a hand-over commits with
   * the removal that caused it: `scoped` moves that transaction into the owner's scope, `unscoped` out of every scope.
   */
  onTx(tx: Tx): {
    index: Pick<Index, 'heldBy' | 'owners'>;
    scoped(owner: Owner): Promise<Store>;
    unscoped(): Promise<void>;
  };
  /** `work` in one transaction with no workspace set: the saved answers, and the console's search. */
  answers<T>(work: (store: AnswerStore, tx: Tx) => Promise<T>): Promise<T>;
  /** `work` in one transaction with no workspace set: the known problems. */
  problems<T>(work: (store: ProblemStore, tx: Tx) => Promise<T>): Promise<T>;
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  /** Stores the followers' notification in the transaction that stops them following. */
  onProblemFixed?(tx: Tx, fixed: ProblemFixed): Promise<void>;
  isActiveMember(tx: Tx, workspaceId: string, userId: string): Promise<boolean>;
  /** Runs in the reply's transaction, before its audit entries: where the asker's notification is stored. */
  onTeamReply?(tx: Tx, reply: TeamReply): Promise<void>;
  /** The same for a candidate's question: where their one email is queued (AIV-P2-194). */
  onCandidateReply(tx: Tx, reply: CandidateReply): Promise<void>;
  now(): Date;
};

const id = z.uuid();
const querySchema = z
  .object({ filter: z.enum(QUEUE_FILTERS).default('all'), page: pageSchema, workspaceId: id.optional() })
  .strict();

const done = (r: SupportRequest) => Number(r.status === 'fixed' || r.status === 'closed');

export function consoleUseCases(p: ConsolePorts) {
  async function record(
    tx: Tx,
    request: SupportRequest,
    operatorId: string,
    action: NewEntry['action'] & PlatformAction,
    after?: Values,
  ) {
    const entry = { action, subject: { type: 'support_request', id: request.id } };
    const { workspaceId } = request;
    await p.audit.recordPlatform(
      { actorId: operatorId, ...entry, after: { ...after, ...(workspaceId && { workspaceId }) } },
      tx,
    );
    // A candidate's question belongs to no workspace, so only the platform log has it.
    if (!workspaceId) return;
    await p.audit.record(
      { tx, workspaceId, actor: { type: 'operator', id: operatorId } },
      { ...entry, ...(after && { after }) },
    );
  }

  /** A saved answer belongs to no workspace, so the platform log only, by id. */
  const recordAnswer = (tx: Tx, operatorId: string, action: PlatformAction, answerId: string) =>
    p.audit.recordPlatform(
      { actorId: operatorId, action, subject: { type: 'support_saved_answer', id: answerId } },
      tx,
    );

  /** `work` on the request in its owner's scope, locked unless `lock` is undefined. */
  async function onRequest<T>(
    requestId: string,
    work: (request: SupportRequest, store: Store, tx: Tx, owner: Owner) => Promise<T>,
    lock: 'lock' | 'read' = 'lock',
  ): Promise<T> {
    const owner = await p.index.ownerOf(parse(id, requestId));
    if (!owner) throw new SupportError('not_found');
    return p.inOwner(owner, async (store, tx) => {
      const request = await store.find(requestId, lock === 'lock' ? 'lock' : undefined);
      if (!request) throw new SupportError('not_found');
      return work(request, store, tx, owner);
    });
  }

  const minutesLeft = (request: SupportRequest) =>
    request.firstAnsweredAt ? null : supportMinutesLeft(p.now(), request.dueAt);

  /** A known problem belongs to no workspace, so the platform log only, by id. */
  const recordProblem = (tx: Tx, operatorId: string, action: PlatformAction, problemId: string) =>
    p.audit.recordPlatform({ actorId: operatorId, action, subject: { type: 'support_problem', id: problemId } }, tx);

  const problemOf = async (problemId: string) => {
    const found = await p.problems((store) => store.find(parse(id, problemId)));
    if (!found) throw new SupportError('not_found');
    return found;
  };

  /** A request as a list shows it: the title only. Its text is read, and that read audited, with getRequestAsTeam. */
  async function rowsOf(found: IndexRow[]) {
    // One after another: ten transactions at once would take most of the web app's connection pool.
    const requests = [];
    for (const { requestId, owner } of found) {
      const request = await p.inOwner(owner, (store) => store.find(requestId));
      if (!request) continue;
      const { text: _text, ...row } = request;
      requests.push({ ...row, minutesLeft: minutesLeft(request) });
    }
    return requests;
  }

  /** A reply or a note. A repeated send returns the first one and records nothing. */
  async function send(
    operatorId: string,
    requestId: string,
    kind: 'team' | 'note',
    { key, text, solve }: { key: string; text: string; solve?: boolean },
    /** "Answer all": whoever sent this key already counts, and the request must still be in the problem. */
    problemId?: string,
  ): Promise<{ messageId: string }> {
    parse(id, operatorId);
    return onRequest(requestId, async (request, store, tx, owner) => {
      // An "answer all" sent again by another operator must find the first one too.
      const sent = await store.findMessage(requestId, problemId ? null : operatorId, key);
      if (sent) return { messageId: sent };
      if (problemId && request.problemId !== problemId) throw new SupportError('not_in_problem');
      // A candidate cannot write back, so an answer to their question is the fix: it then closes itself like any other.
      const solved = solve || (kind === 'team' && 'accountId' in owner);
      const next = move(request, kind === 'note' ? 'note' : solved ? 'team_solve' : 'team_reply');
      const at = p.now();
      const messageId = uuidv7(at.getTime());
      await store.insertMessage({ id: messageId, requestId, kind, authorUserId: operatorId, key, text, createdAt: at });
      // A note is nothing the asker sees, so it changes neither the status nor "latest change".
      if (kind === 'team') {
        await store.update(requestId, {
          ...next,
          ...(!request.firstAnsweredAt && { firstAnsweredAt: at }),
          teamReply: true,
          updatedAt: at,
        });
        const { workspaceId, askerUserId } = request;
        if ('accountId' in owner) await p.onCandidateReply(tx, { accountId: owner.accountId, requestId, messageId });
        else if (workspaceId && askerUserId)
          await p.onTeamReply?.(tx, { workspaceId, requestId, askerUserId, messageId });
      }
      const action =
        kind === 'note' ? 'support.note_added' : solved ? 'support.request_solved' : 'support.team_replied';
      await record(tx, request, operatorId, action, { messageId, status: next?.status ?? request.status });
      return { messageId };
    });
  }

  return {
    /**
     * Open requests of every workspace, least time left first: unanswered ones, then answered, then waiting. With
     * `workspaceId`, that company's only (the counts too); a candidate's question has none, so it is never among them.
     */
    async listRequests(operatorId: string, query: unknown = {}) {
      const { filter, page, workspaceId } = parse(querySchema, query);
      const { rows, counts } = await p.index.queue(filter, parse(id, operatorId), page, workspaceId);
      const requests = await rowsOf(rows);
      return {
        requests,
        counts,
        total: counts[filter],
        page,
        pageSize: PAGE_SIZE,
      };
    },

    /**
     * Requests, solved ones too, by number ("CR-1004", "1004") or words of the title: the one with that number first,
     * then open ones. Never the text of a request, and the term is kept nowhere. The caller has checked `support.answer`.
     * shortcut: one scoped read for each workspace and candidate account with a request, per search. Workspaces stay few;
     * candidate accounts are unbounded, so hold the number (or the title) where one read covers them once there are
     * hundreds.
     */
    async search(term: string, limit: number) {
      const words = term.trim();
      const digits = /^(?:cr-?\s*)?(\d{1,9})$/i.exec(words)?.[1];
      const number = digits ? Number(digits) : null;
      // One transaction, moved into each owner's scope in turn as `handOver` does, so row-level security is unchanged.
      const found = await p.answers(async (_answers, tx) => {
        const { index, scoped } = p.onTx(tx);
        const rows: SupportRequest[] = [];
        for (const owner of await index.owners())
          rows.push(...(await (await scoped(owner)).search(number, words, limit)));
        return rows;
      });
      const exact = number === null ? null : requestNumber(number);
      const rank = (r: SupportRequest) => (r.number === exact ? -1 : done(r));
      return found
        .toSorted((a, b) => rank(a) - rank(b) || b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .map(({ text: _text, ...row }) => row);
    },

    /** How many open requests each filter shows: the console menu's count is `all`. */
    counts: async (operatorId: string) => (await p.index.queue('all', parse(id, operatorId), 1)).counts,

    listSavedAnswers: () => p.answers((store) => store.list()),

    /** Adds the answer, or edits the one with its id. */
    async saveAnswer(operatorId: string, input: unknown): Promise<void> {
      parse(id, operatorId);
      const answer = parse(savedAnswerSchema, input);
      await p.answers(async (store, tx) => {
        await store.save(answer, p.now());
        await recordAnswer(tx, operatorId, 'support.answer_saved', answer.id);
      });
    },

    async removeAnswer(operatorId: string, answerId: string): Promise<void> {
      parse(id, operatorId);
      parse(id, answerId);
      await p.answers(async (store, tx) => {
        if (await store.remove(answerId)) await recordAnswer(tx, operatorId, 'support.answer_removed', answerId);
      });
    },

    /** Open requests each operator holds, by user id; an operator with none has no key. */
    openCounts: () => p.index.openByAssignee(),

    /**
     * How the bell names a request (AIV-P2-230): its number and, for a candidate's question, how their account id ends;
     * never its title. Null when it is gone.
     */
    async labelOf(requestId: string): Promise<{ number: string; candidateEnding: string | null } | null> {
      const owner = await p.index.ownerOf(parse(id, requestId));
      const request = owner && (await p.inOwner(owner, (store) => store.find(requestId)));
      return request ? { number: request.number, candidateEnding: request.candidate?.ending ?? null } : null;
    },

    /** The open requests an operator holds, oldest first, by number ("CR-2041"): what is handed over when they leave. */
    async heldBy(userId: string): Promise<{ requestId: string; number: string }[]> {
      const held: { requestId: string; number: string }[] = [];
      // One after another, as `rowsOf` reads: each is its own scoped transaction, and a person may hold many.
      for (const { requestId, owner } of await p.index.heldBy(parse(id, userId))) {
        const number = await p.inOwner(owner, async (store) => (await store.find(requestId))?.number);
        if (number) held.push({ requestId, number });
      }
      return held;
    },

    /**
     * A person leaves the operator team (AIV-P2-203): each open request `fromUserId` holds goes to `toUserId`, whom the
     * caller has checked may answer support, on the caller's transaction `tx`, so it commits or rolls back with their
     * removal. Each move is audited `support.request_assigned` in both logs, as `assignRequest` is. Answers how many
     * open requests they held; with no `toUserId` nothing moves, and the caller refuses the removal when that is not 0.
     * shortcut: a request the person takes, or is passed, after this reads the index and before the removal commits
     * stays with them (this module cannot see the team, so `takeRequest` and `assignRequest` cannot wait for it); it
     * stays in the queue's "All" for anyone to take over. Lock the assignee in those two when removals become routine.
     */
    async handOver(tx: Tx, input: { actorId: string; fromUserId: string; toUserId: string | null }): Promise<number> {
      const { actorId, fromUserId, toUserId } = input;
      const { index, scoped, unscoped } = p.onTx(tx);
      const rows = await index.heldBy(parse(id, fromUserId));
      if (toUserId === null) return rows.length;
      parse(id, toUserId);
      for (const { requestId, owner } of rows) {
        const store = await scoped(owner);
        // Locked request first, then its index row, as every other writer does: one taken or passed on meanwhile stays.
        const request = await store.find(requestId, 'lock');
        if (request?.assigneeUserId !== fromUserId || request.status === 'closed') continue;
        await store.update(requestId, { assigneeUserId: toUserId });
        await record(tx, request, actorId, 'support.request_assigned', { assigneeUserId: toUserId });
      }
      await unscoped();
      return rows.length;
    },

    /** The request with its text and notes. Reading what a customer wrote is audited (ADR-012 point 8). */
    async getRequestAsTeam(operatorId: string, requestId: string) {
      parse(id, operatorId);
      return onRequest(
        requestId,
        async (request, store, tx) => {
          const messages = await store.messages(request.id, 'team');
          await record(tx, request, operatorId, 'support.request_viewed');
          return { request: { ...request, minutesLeft: minutesLeft(request) }, messages };
        },
        'read',
      );
    },

    /** Takes it only while nobody has it; otherwise says who does. */
    async takeRequest(operatorId: string, requestId: string) {
      parse(id, operatorId);
      return onRequest(requestId, async (request, store, tx) => {
        if (request.status === 'closed') throw new SupportError('closed');
        const taken = await store.take(requestId, operatorId);
        if (!taken) return { taken: false, assigneeUserId: request.assigneeUserId };
        await record(tx, request, operatorId, 'support.request_assigned', { assigneeUserId: operatorId });
        return { taken: true, assigneeUserId: operatorId };
      });
    },

    /** Passes it to `assigneeUserId`, whom the caller has checked is an operator. */
    async assignRequest(operatorId: string, requestId: string, assigneeUserId: string): Promise<void> {
      parse(id, operatorId);
      parse(id, assigneeUserId);
      await onRequest(requestId, async (request, store, tx) => {
        if (request.status === 'closed') throw new SupportError('closed');
        if (request.assigneeUserId === assigneeUserId) return;
        // Who holds it is not news for the asker, so their "latest change" stays.
        await store.update(requestId, { assigneeUserId });
        await record(tx, request, operatorId, 'support.request_assigned', { assigneeUserId });
      });
    },

    async createForCustomer(operatorId: string, input: unknown): Promise<SupportRequest> {
      parse(id, operatorId);
      const { workspaceId, memberUserId, ...values } = parse(createForCustomerSchema, input);
      return p.inOwner({ workspaceId }, async (store, tx) => {
        if (!(await p.isActiveMember(tx, workspaceId, memberUserId))) throw new SupportError('not_a_member');
        const at = p.now();
        const created = await store.insert({
          ...values,
          id: uuidv7(at.getTime()),
          askerUserId: memberUserId,
          context: {},
          dueAt: dueAt(values.stuck, at),
          createdAt: at,
        });
        if (!created) {
          const first = await store.findByKey(memberUserId, values.requestKey);
          if (!first) throw new SupportError('not_found');
          return first;
        }
        await record(tx, created, operatorId, 'support.request_created', { status: created.status });
        return created;
      });
    },

    /** "Send, wait for them", or "Send and solve" with `solve`. */
    replyAsTeam: (operatorId: string, requestId: string, input: unknown) =>
      send(operatorId, requestId, 'team', parse(teamReplySchema, input)),

    noteAsTeam: (operatorId: string, requestId: string, input: unknown) =>
      send(operatorId, requestId, 'note', parse(messageSchema, input)),

    async solveAsTeam(operatorId: string, requestId: string): Promise<void> {
      parse(id, operatorId);
      await onRequest(requestId, async (request, store, tx) => {
        const next = move(request, 'team_solve');
        if (request.status === 'fixed') return;
        await store.update(requestId, { ...next, updatedAt: p.now() });
        // The asker is asked "Is it solved?", so they hear of it as of a reply.
        const { workspaceId, askerUserId } = request;
        if (workspaceId && askerUserId)
          await p.onTeamReply?.(tx, { workspaceId, requestId, askerUserId, messageId: null });
        await record(tx, request, operatorId, 'support.request_solved', { status: 'fixed' });
      });
    },

    /** Every open problem and any fixed one with followers still to tell, each with its requests not closed. */
    async listProblems() {
      const [found, counts] = await Promise.all([p.problems((store) => store.current()), p.index.problemCounts()]);
      return found.map((problem) => ({ ...problem, openRequests: counts[problem.id] ?? 0 }));
    },

    /** One problem with all its requests, the closed ones too. */
    async getProblem(problemId: string) {
      const found = await problemOf(problemId);
      const [requests, pending] = await Promise.all([
        p.index.ofProblem(found.id).then(rowsOf),
        p.problems((store) => store.pending(found.id)),
      ]);
      return { problem: found, requests, pendingWorkspaces: pending.length };
    },

    async openProblem(operatorId: string, input: unknown): Promise<void> {
      parse(id, operatorId);
      const values = parse(problemSchema, input);
      await p.problems(async (store, tx) => {
        if (await store.insert({ ...values, startedAt: p.now() }))
          await recordProblem(tx, operatorId, 'support.problem_opened', values.id);
      });
    },

    /** Puts the request in an open problem, or with `problemId` null takes it out. */
    async groupRequest(operatorId: string, requestId: string, problemId: string | null): Promise<void> {
      parse(id, operatorId);
      if (problemId !== null && (await problemOf(problemId)).status === 'fixed')
        throw new SupportError('problem_fixed');
      await onRequest(requestId, async (request, store, tx) => {
        if (request.problemId === problemId) return;
        if (problemId !== null && request.status === 'closed') throw new SupportError('closed');
        // Which problem it is part of is not news for the asker, so their "latest change" stays.
        await store.update(requestId, { problemId });
        await record(tx, request, operatorId, 'support.request_grouped', { problemId });
      });
    },

    /** The team's reply to each named request of the problem, one after another, each in its own workspace. */
    async answerProblem(operatorId: string, problemId: string, input: unknown) {
      parse(id, operatorId);
      const { text, requestIds } = parse(problemAnswerSchema, input);
      const found = await problemOf(problemId);
      const key = problemAnswerKey(found.id, text);
      let answered = 0;
      const refused: Refused[] = [];
      for (const requestId of new Set(requestIds))
        try {
          await send(operatorId, requestId, 'team', { key, text }, found.id);
          answered++;
        } catch (error) {
          if (!(error instanceof SupportError))
            // The error's name only: its text can carry a row's values.
            log.error(
              { area: 'support', requestId, 'error.type': error instanceof Error ? error.name : 'unknown' },
              'problem answer failed for a request',
            );
          refused.push({ requestId, reason: error instanceof SupportError ? error.code : 'failed' });
        }
      return { answered, refused };
    },

    /**
     * Marks it fixed and tells each follower once. Safe to run again: a workspace's followers are taken and told in one
     * transaction, so only those not yet told are left.
     */
    async fixProblem(operatorId: string, problemId: string): Promise<{ failed: number }> {
      parse(id, operatorId);
      parse(id, problemId);
      await p.problems(async (store, tx) => {
        const found = await store.find(problemId, 'update');
        if (!found) throw new SupportError('not_found');
        if (found.status === 'fixed') return;
        await store.fix(problemId, p.now());
        await recordProblem(tx, operatorId, 'support.problem_fixed', problemId);
      });
      let failed = 0;
      for (const workspaceId of await p.problems((store) => store.pending(problemId)))
        try {
          await p.inOwner({ workspaceId }, async (store, tx) => {
            const userIds = await store.takeFollowers(problemId);
            if (userIds.length) await p.onProblemFixed?.(tx, { workspaceId, problemId, userIds });
          });
        } catch (error) {
          failed++;
          log.error(
            { area: 'support', workspaceId, problemId, 'error.type': error instanceof Error ? error.name : 'unknown' },
            'problem followers not told for a workspace',
          );
        }
      return { failed };
    },

    /** Today's figures (Gulf day); each is null when there is nothing to count. */
    async todayFigures() {
      const since = gulfDayStart(p.now());
      return figures(await p.index.today(since), since, supportMinutesBetween);
    },

    /** Every request made since `from`, for the business dashboard (AIV-P2-222). */
    requestsSince: (from: Date) => p.index.since(from),

    workspaceFacts: (workspaceId: string) => p.index.workspaceFacts(parse(id, workspaceId), gulfMonthStart(p.now())),
  };
}
