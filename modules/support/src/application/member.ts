// What a workspace member does with their own requests; an admin also with the workspace's (AIV-P2-184). Everyone else
// reads "not found". Each write is audited, last in the transaction, with ids only.
import type { AuditContract, NewEntry } from '@credalent/audit';
import { uuidv7 } from '@credalent/db/uuidv7';
import { isAdmin, ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { z } from 'zod';
import {
  createSchema,
  dueAt,
  messageSchema,
  move,
  PAGE_SIZE,
  pageSchema,
  parse,
  ratingSchema,
  SupportError,
  type Problem,
  type SupportRequest,
} from '../domain/request.ts';
import type { ProblemStore, Store } from './ports.ts';

export type MemberPorts = {
  authorize: WorkspacesContract['authorize'];
  storeFor(ctx: WorkspaceContext): Store;
  problemsFor(ctx: WorkspaceContext): ProblemStore;
  audit: Pick<AuditContract, 'record'>;
  now(): Date;
};

export function memberUseCases({ authorize, storeFor, problemsFor, audit, now }: MemberPorts) {
  const record = (ctx: WorkspaceContext, requestId: string, action: NewEntry['action'], after?: NewEntry['after']) =>
    audit.record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      { action, subject: { type: 'support_request', id: requestId }, ...(after && { after }) },
    );

  /** The request, for its asker or a workspace admin only. */
  async function mine(ctx: WorkspaceContext, requestId: string, lock?: 'lock') {
    await authorize(ctx, 'support.request');
    const found = await storeFor(ctx).find(requestId, lock);
    if (!found || (!isAdmin(ctx.role) && found.askerUserId !== ctx.userId)) throw new SupportError('not_found');
    return found;
  }

  /** Moves the status by one of the asker's buttons; a repeat changes and records nothing. */
  async function press(ctx: WorkspaceContext, requestId: string, event: 'solved' | 'not_yet' | 'close') {
    const request = await mine(ctx, requestId, 'lock');
    const next = move(request, event);
    if (!next) return request;
    const at = now();
    const updated = await storeFor(ctx).update(requestId, {
      ...next,
      ...(next.status === 'closed' && { closedAt: at }),
      updatedAt: at,
    });
    const action = next.status === 'closed' ? 'support.request_closed' : 'support.request_reopened';
    await record(ctx, requestId, action, { status: next.status });
    return updated;
  }

  return {
    /** The open known problems, each with whether this member follows it. */
    async openProblems(ctx: WorkspaceContext): Promise<(Problem & { following: boolean })[]> {
      await authorize(ctx, 'support.request');
      const found = (await problemsFor(ctx).current()).filter((p) => p.status === 'open');
      const followed = new Set(found.length ? await storeFor(ctx).followed(ctx.userId) : []);
      return found.map(({ pendingWorkspaces: _n, ...p }) => ({ ...p, following: followed.has(p.id) }));
    },

    /** "Follow it", "Tell me when it is fixed": once per member and problem, and no request. */
    async follow(ctx: WorkspaceContext, problemId: string): Promise<void> {
      await authorize(ctx, 'support.request');
      const found = await problemsFor(ctx).find(parse(z.uuid(), problemId), 'share');
      if (!found) throw new SupportError('not_found');
      if (found.status === 'fixed') throw new SupportError('problem_fixed');
      if (!(await storeFor(ctx).follow(found.id, ctx.userId, now()))) return;
      await audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        { action: 'support.problem_followed', subject: { type: 'support_problem', id: found.id } },
      );
    },

    async create(ctx: WorkspaceContext, input: unknown): Promise<SupportRequest> {
      await authorize(ctx, 'support.request');
      const values = parse(createSchema, input);
      const store = storeFor(ctx);
      const at = now();
      const created = await store.insert({
        ...values,
        id: uuidv7(at.getTime()),
        askerUserId: ctx.userId,
        dueAt: dueAt(values.stuck, at),
        createdAt: at,
      });
      if (!created) {
        const first = await store.findByKey(ctx.userId, values.requestKey);
        if (!first) throw new SupportError('not_found');
        return first;
      }
      await record(ctx, created.id, 'support.request_created', { status: created.status });
      return created;
    },

    async list(ctx: WorkspaceContext, { scope, page }: { scope: 'mine' | 'workspace'; page?: number }) {
      await authorize(ctx, 'support.request');
      if (scope === 'workspace' && !isAdmin(ctx.role)) throw new ForbiddenError();
      const at = parse(pageSchema, page);
      const found = await storeFor(ctx).list(scope === 'workspace' ? null : ctx.userId, at);
      return { ...found, page: at, pageSize: PAGE_SIZE };
    },

    /** Admins (`member.invite`, AIV-P2-213): a person's requests that are not closed. */
    async listOpenOf(ctx: WorkspaceContext, userId: string): Promise<SupportRequest[]> {
      await authorize(ctx, 'member.invite');
      return storeFor(ctx).openOf(userId);
    },

    /**
     * Admins (AIV-P2-213): `to` becomes the asker, so the team's answers reach them. What was written keeps its author.
     * `not_found` for one that closed meanwhile or is not `from`'s. The caller checks that `to` is an active member.
     */
    async passOn(ctx: WorkspaceContext, requestId: string, { from, to }: { from: string; to: string }) {
      await authorize(ctx, 'member.invite');
      const found = await storeFor(ctx).find(requestId, 'lock');
      if (!found || found.askerUserId !== from || found.status === 'closed') throw new SupportError('not_found');
      await storeFor(ctx).update(requestId, { askerUserId: to });
      await audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'support.request_handed_over',
          subject: { type: 'support_request', id: requestId },
          before: { askerUserId: from },
          after: { askerUserId: to },
        },
      );
    },

    async get(ctx: WorkspaceContext, requestId: string) {
      const request = await mine(ctx, requestId);
      return { request, messages: await storeFor(ctx).messages(requestId, 'member') };
    },

    async reply(ctx: WorkspaceContext, requestId: string, input: unknown): Promise<{ messageId: string }> {
      const { key, text } = parse(messageSchema, input);
      const request = await mine(ctx, requestId, 'lock');
      const store = storeFor(ctx);
      const sent = await store.findMessage(requestId, ctx.userId, key);
      if (sent) return { messageId: sent };
      const next = move(request, 'member_reply');
      const at = now();
      const messageId = uuidv7(at.getTime());
      await store.insertMessage({
        id: messageId,
        requestId,
        kind: 'member',
        authorUserId: ctx.userId,
        key,
        text,
        createdAt: at,
      });
      await store.update(requestId, { ...next, updatedAt: at });
      await record(ctx, requestId, 'support.replied', { messageId, status: next?.status ?? request.status });
      return { messageId };
    },

    /** `messageId` null removes the request's own title and text. */
    async removeText(ctx: WorkspaceContext, requestId: string, messageId: string | null): Promise<void> {
      const request = await mine(ctx, requestId, 'lock');
      const store = storeFor(ctx);
      const at = now();
      if (messageId === null) {
        if (request.text === null) return;
        await store.update(requestId, { textRemovedAt: at, updatedAt: at });
      } else {
        const removed = await store.removeMessage(requestId, messageId, at);
        if (removed === null) throw new SupportError('not_found');
        if (!removed) return;
      }
      await record(ctx, requestId, 'support.message_removed', { ...(messageId && { messageId }) });
    },

    answerSolved: (ctx: WorkspaceContext, requestId: string, solved: boolean) =>
      press(ctx, requestId, solved ? 'solved' : 'not_yet'),

    close: (ctx: WorkspaceContext, requestId: string) => press(ctx, requestId, 'close'),

    async rate(ctx: WorkspaceContext, requestId: string, rating: unknown): Promise<SupportRequest> {
      const value = parse(ratingSchema, rating);
      const request = await mine(ctx, requestId, 'lock');
      if (request.status !== 'closed') throw new SupportError('not_closed');
      if (request.rating === value) return request;
      const at = now();
      const updated = await storeFor(ctx).update(requestId, { rating: value, ratedAt: at, updatedAt: at });
      await record(ctx, requestId, 'support.request_rated', { rating: value });
      return updated;
    },
  };
}
