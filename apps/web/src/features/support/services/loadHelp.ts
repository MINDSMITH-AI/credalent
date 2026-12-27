import 'server-only';
import { SupportError, supportMinutesLeft, type SupportRequest } from '@credalent/support';
import { settleRead } from '@credalent/notifications/composition';
import { isAdmin, ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { getJobs } from '@/server/jobs';
import { getSupport } from '@/server/support';
import { inActiveWorkspace } from '@/server/workspace';
import {
  helperName,
  requestIdSchema,
  standing,
  type KnownProblem,
  type RequestDetail,
  type RequestRow,
} from '../domain/help.ts';

type RequestList = { rows: RequestRow[]; total: number; page: number; pageSize: number; admin: boolean };

/** The member's own requests, an admin's the whole workspace's, 10 a page. */
export async function loadRequests(page: number): Promise<RequestList | null> {
  const found = await inActiveWorkspace(async (ctx) => {
    const admin = isAdmin(ctx.role);
    const list = await getSupport().list(ctx, { scope: admin ? 'workspace' : 'mine', page });
    const rows: RequestRow[] = list.requests.map((r) => ({
      id: r.id,
      number: r.number,
      title: r.title,
      standing: standing(r),
      updatedAt: r.updatedAt,
    }));
    return { rows, total: list.total, page: list.page, pageSize: list.pageSize, admin };
  });
  const last = found && Math.ceil(found.value.total / found.value.pageSize);
  // A page past the end, for example after requests closed, is the last one.
  if (last && page > last) return loadRequests(last);
  return found?.value ?? null;
}

/** The open known problems (AIV-P2-189), each with whether this member already follows it. */
export async function loadProblems(): Promise<KnownProblem[]> {
  const found = await inActiveWorkspace(async (ctx) =>
    (await getSupport().openProblems(ctx)).map(({ id, title, text, subject, startedAt, following }) => ({
      id,
      title,
      text,
      subject,
      startedAt,
      following,
    })),
  );
  return found?.value ?? [];
}

/** The job's title, only for a member who may open that job: the id in the context came from a browser. */
async function jobTitle(ctx: WorkspaceContext, jobId: string | undefined) {
  if (!jobId) return null;
  try {
    return (await getJobs().getJob(ctx, jobId))?.title ?? null;
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}

async function detail(ctx: WorkspaceContext, requestId: string): Promise<RequestDetail> {
  const { request, messages } = await getSupport().get(ctx, requestId);
  const ids = [request.askerUserId, request.assigneeUserId, ...messages.map((m) => m.authorUserId)];
  const users = await getIdentity().getUsers([...new Set(ids.filter((id) => id !== null))], { tx: ctx.tx });
  const name = (id: string) => users.get(id)?.displayName ?? null;
  // Never an email, for the team or a colleague.
  const colleague = (id: string) => (name(id)?.includes('@') ? null : name(id));
  const view = (m: {
    id: string | null;
    team: boolean;
    authorUserId: string;
    text: string | null;
    createdAt: Date;
  }) => ({
    id: m.id,
    createdAt: m.createdAt,
    text: m.text,
    ...(m.team
      ? { from: 'team' as const, author: helperName(name(m.authorUserId)) }
      : m.authorUserId === ctx.userId
        ? { from: 'you' as const, author: null }
        : { from: 'colleague' as const, author: colleague(m.authorUserId) }),
  });
  return {
    id: request.id,
    number: request.number,
    title: request.title,
    status: request.status,
    waiting: request.waiting,
    closesAt: request.closesAt,
    subject: request.subject,
    stuck: request.stuck,
    createdAt: request.createdAt,
    rating: request.rating,
    helper: request.assigneeUserId ? helperName(name(request.assigneeUserId)) : null,
    firstAnswerMinutes: answeredAfter(request),
    job: await jobTitle(ctx, request.context.jobId),
    messages: [
      view({
        id: null,
        team: false,
        // Only a candidate's question has no asker, and no member can read one.
        authorUserId: request.askerUserId ?? '',
        text: request.text,
        createdAt: request.createdAt,
      }),
      // SAFETY: the module never returns a note to a member (ADR-028 point 5).
      ...messages.map((m) => view({ ...m, team: m.kind === 'team' })),
    ],
  };
}

const answeredAfter = ({ createdAt, firstAnsweredAt }: SupportRequest) =>
  firstAnsweredAt && supportMinutesLeft(createdAt, firstAnsweredAt);

/**
 * One request for its asker or an admin; null for anyone else, another workspace or an address that is no id. It
 * settles nothing: a page's metadata also runs when a link to it is only prefetched.
 */
export const loadRequest = (requestId: string) => read(requestId, false);

/** The same, once the page itself is opened: "Support replied to you" is settled for this reader. */
export const openRequest = (requestId: string) => read(requestId, true);

async function read(requestId: string, opened: boolean): Promise<RequestDetail | null> {
  if (!requestIdSchema.safeParse(requestId).success) return null;
  const found = await inActiveWorkspace(async (ctx) => {
    try {
      // Before the conversation is read, so an answer sent meanwhile keeps its own notification.
      if (opened) await settleRead(ctx, { subject: 'support_reply', refId: requestId, at: clock() });
      return await detail(ctx, requestId);
    } catch (error) {
      if (error instanceof SupportError && error.code === 'not_found') return null;
      throw error;
    }
  });
  return found?.value ?? null;
}
