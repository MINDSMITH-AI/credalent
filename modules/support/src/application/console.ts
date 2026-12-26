// What the operator team does (AIV-P2-184, ADR-028 points 3 and 4). No member context and no role check: only code
// behind platformOperator() may call these. The index says which workspace a request is in; the request itself is read
// and written inside that workspace's own transaction. Each change is audited in both logs (ADR-012 point 8), last.
import type { AuditContract, NewEntry, PlatformAction, Values } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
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
  QUEUE_FILTERS,
  savedAnswerSchema,
  SupportError,
  teamReplySchema,
  type Owner,
  type SupportRequest,
} from '../domain/request.ts';
import type { AnswerStore, Index, Store } from './ports.ts';

export type TeamReply = { workspaceId: string; requestId: string; askerUserId: string; messageId: string | null };

export type CandidateReply = { accountId: string; requestId: string; messageId: string };

export type ConsolePorts = {
  /** `work` in the owner's own scoped transaction: `withWorkspace`, or `withCandidateAccount`. */
  inOwner<T>(owner: Owner, work: (store: Store, tx: Tx) => Promise<T>): Promise<T>;
  index: Index;
  /** `work` in one transaction with no workspace set: the saved answers. */
  answers<T>(work: (store: AnswerStore, tx: Tx) => Promise<T>): Promise<T>;
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  isActiveMember(tx: Tx, workspaceId: string, userId: string): Promise<boolean>;
  /** Runs in the reply's transaction, before its audit entries: where the asker's notification is stored. */
  onTeamReply?(tx: Tx, reply: TeamReply): Promise<void>;
  /** The same for a candidate's question: where their one email is queued (AIV-P2-194). */
  onCandidateReply(tx: Tx, reply: CandidateReply): Promise<void>;
  now(): Date;
};

const id = z.uuid();
const querySchema = z.object({ filter: z.enum(QUEUE_FILTERS).default('all'), page: pageSchema }).strict();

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

  /** A reply or a note. A repeated send returns the first one and records nothing. */
  async function send(
    operatorId: string,
    requestId: string,
    kind: 'team' | 'note',
    { key, text, solve }: { key: string; text: string; solve?: boolean },
  ): Promise<{ messageId: string }> {
    parse(id, operatorId);
    return onRequest(requestId, async (request, store, tx, owner) => {
      const sent = await store.findMessage(requestId, operatorId, key);
      if (sent) return { messageId: sent };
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
    /** Open requests of every workspace, least time left first: unanswered ones, then answered, then waiting. */
    async listRequests(operatorId: string, query: unknown = {}) {
      const { filter, page } = parse(querySchema, query);
      const { rows, counts } = await p.index.queue(filter, parse(id, operatorId), page);
      // One after another: ten transactions at once would take most of the web app's connection pool.
      const requests = [];
      for (const { requestId, owner } of rows) {
        const found = await p.inOwner(owner, (store) => store.find(requestId));
        if (!found) continue;
        // The list shows the title only: the text is read, and that read audited, with getRequestAsTeam.
        const { text: _text, ...row } = found;
        requests.push({ ...row, minutesLeft: minutesLeft(found) });
      }
      return {
        requests,
        counts,
        total: counts[filter],
        page,
        pageSize: PAGE_SIZE,
      };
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

    /** Today's figures (Gulf day); each is null when there is nothing to count. */
    async todayFigures() {
      const since = gulfDayStart(p.now());
      return figures(await p.index.today(since), since, supportMinutesBetween);
    },

    workspaceFacts: (workspaceId: string) => p.index.workspaceFacts(parse(id, workspaceId), gulfMonthStart(p.now())),
  };
}
