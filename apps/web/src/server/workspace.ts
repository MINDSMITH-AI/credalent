import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { assertJobOpen, JobClosedError } from '@credalent/jobs';
import {
  isAdmin,
  recruits,
  ForbiddenError,
  JOBS_IN_REACH,
  SecondFactorRequiredError,
  trialEnded,
  WorkspacePausedError,
  type Action,
  type InWorkspace,
  type JobResource,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { annotateSpan, withSpan } from '@credalent/observability';
import { handOverBell } from '@credalent/notifications/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { revalidatePath } from 'next/cache';
import type { Route } from 'next';
import { headers } from 'next/headers';
import { forbidden, redirect, unauthorized } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { secondFactorHref } from '@/features/sign-in/domain/signIn.ts';
import { getIdentity, getSessionUserId, sessionProof, type SessionLimits } from './auth';
import { clock } from './clock';
import { getDb, getProbeDb } from './db';
import { env } from './env';
import { pilotMode } from './flags';
import { getJobs } from './jobs';

// The request context (AIV-P0-010, ADR-005): every server action, route handler and recruiter page runs in the
// signed-in user's active workspace, which is held server-side. The browser never names the workspace.

let workspaces: WorkspacesContract | undefined;
let sessionWorkspaces: WorkspacesContract | undefined;
// "Copy the link again" on a closed job's owner invitation is refused (AIV-P1-517); jobs is read when it is called, so
// the two modules' app instances may be made in any order.
export const getWorkspaces = (): WorkspacesContract =>
  (workspaces ??= createWorkspaces(
    getDb(),
    createAudit(getDb()),
    clock,
    async (ctx, jobId) => assertJobOpen(await getJobs().getJob(ctx, jobId)),
    async (ctx) => (await getJobs().listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
    handOverBell(clock),
  ));

// A second factor counts for admin actions for 12 hours after it was proven (AIV-P1-396), however long the session.
const SECOND_FACTOR_HOURS = 12;

/** Whether a second factor proven at `mfaAt` (seconds) is still fresh at `now`. Exported for its test. */
export const freshSecondFactor = (mfaAt: number | null | undefined, now: number): boolean =>
  typeof mfaAt === 'number' && now - mfaAt <= SECOND_FACTOR_HOURS * 60 * 60;

const proofFresh = async () =>
  freshSecondFactor((await sessionProof())?.mfaAt, Math.floor(Date.now() / 1000)) ||
  env().ADMIN_SECOND_FACTOR === 'off';

/** The request's session for the workspace context: who, and whether a fresh second factor is proven (AIV-P1-396). */
const sessionOf = async (userId: string) => ({ userId, secondFactor: await proofFresh() });

/** The path of the referring page (for a server action, the page it was posted from), or undefined; path only, never a query. */
async function postedFrom(): Promise<string | undefined> {
  const referer = (await headers()).get('referer');
  return (referer && URL.parse(referer)?.pathname) || undefined;
}

/** A refusal from the context: an admin-only action without a second factor signs in again, anything else is 403. */
async function refused(error: unknown, closedPage = ''): Promise<void> {
  if (error instanceof SecondFactorRequiredError) redirect(secondFactorHref(await postedFrom()) as Route);
  // A stale tab on a closed job (AIV-P1-517): back to the job, whose every page says "This job is closed. Reopen it to
  // make changes.", not the generic 403. The transaction has rolled back; the path holds the opaque id only.
  if (error instanceof JobClosedError && z.uuid().safeParse(error.jobId).success) {
    // The tab's job pages were read while it was open: read them again, so they say it is closed and offer nothing.
    // Only commands (server actions) throw it; a page render never does, where revalidatePath would not be allowed.
    revalidatePath(`/app/jobs/${error.jobId}`, 'layout');
    redirect(`/app/jobs/${error.jobId}${closedPage}` as Route);
  }
  if (error instanceof ForbiddenError) forbidden();
}

/**
 * Settings is locked for an admin whose session has no fresh second factor (AIV-P1-396); the sidebar shows the lock and
 * the settings pages say why (AIV-P1-480). Others pass: the page checks the rest.
 */
export async function settingsLocked(): Promise<boolean> {
  const role = (await currentMembership())?.role;
  return !!role && isAdmin(role) && !(await proofFresh());
}

/**
 * The session limits the user's active workspace sets (AIV-P1-398): "Sign out after inactivity" and "Keep me signed in
 * lasts", read in that workspace's own scope after the membership check; null with no workspace or no membership. Part of
 * the session check, so on its connection (auth.ts `sessionReads`).
 */
export async function sessionLimits(userId: string): Promise<SessionLimits | null> {
  const reads = (sessionWorkspaces ??= createWorkspaces(getProbeDb(), createAudit(getProbeDb())));
  const workspaceId = await reads.activeWorkspace(userId);
  if (!workspaceId) return null;
  try {
    return await reads.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const settings = await reads.getSettings(ctx);
      return { idleHours: settings.sessionIdleHours, maxDays: settings.sessionMaxDays };
    });
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}
/** The zone the workspace's times are shown in (AIV-P1-353); a time is never shown in the machine's or the browser's zone. */
export const workspaceTimeZone = async (ctx: WorkspaceContext) => (await getWorkspaces().getSettings(ctx)).timeZone;

// Once per page render, which opens several contexts; React's cache keeps nothing after it, nor in a server action.
// SAFETY: which workspace only. `withWorkspace` still checks the membership and role in every context's own transaction.
const activeWorkspaceOf = cache((userId: string) => getWorkspaces().activeWorkspace(userId));

/**
 * Runs `fn` in the signed-in user's active workspace. No session renders the 401 page; no active workspace yet gives
 * null; not an active member there (removed, paused, forged) renders the 403 page. `closedPage` is the page of a closed
 * job, a fixed path and query, that its refusal opens in place of the job's first one.
 */
async function openActiveWorkspace<T>(
  fn: (ctx: WorkspaceContext) => Promise<T>,
  closedPage?: string,
): Promise<{ value: T } | null> {
  const userId = await getSessionUserId();
  if (!userId) unauthorized();
  // shortcut: the workspace is the person's active one now, not the one an old tab was opened in, so after a removal, a
  // pause or a switch elsewhere that tab's action runs in their other workspace. A record it names is not found there;
  // send the page's workspace with the action and refuse a mismatch before one that only creates something is misplaced.
  const workspaceId = await activeWorkspaceOf(userId);
  if (!workspaceId) return null;
  // Opaque ids only on telemetry (AGENTS.md 1.2): the workspace, never the user's email.
  annotateSpan({ 'workspace.id': workspaceId });
  try {
    return { value: await getWorkspaces().withWorkspace(await sessionOf(userId), workspaceId, fn) };
  } catch (error) {
    await refused(error, closedPage);
    throw error;
  }
}

// AIV-P2-037: nothing of a suspended workspace opens, read or write, by any role (owner, 17 Dec 2026). Here and not
// only in `authorize`, so a page, action or route that reads before it asks is refused too.
// SAFETY: mutation check: removed the throw -> workspace-lockout.test.ts "a page, an action and a route" failed
const unlessPaused =
  <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
  (ctx: WorkspaceContext) => {
    if (ctx.status === 'suspended') throw new WorkspacePausedError(ctx.status);
    return fn(ctx);
  };

/** `openActiveWorkspace`, refused with 403 while the workspace is suspended. */
export const inActiveWorkspace = <T>(fn: (ctx: WorkspaceContext) => Promise<T>, closedPage?: string) =>
  openActiveWorkspace(unlessPaused(fn), closedPage);

/**
 * The steps of a use case that asks a model between short transactions (AIV-P1-169): each runs as `inActiveWorkspace`
 * does, in the workspace the first step found, so a workspace switch while the model answers cannot move a later step.
 * No active workspace, or not a member there, renders the 403 page. `workspaceId` pins the workspace an earlier
 * transaction of the same request already ran in; membership is still checked at every step.
 */
export function workspaceSteps(workspaceId?: string): InWorkspace {
  let pinned = workspaceId;
  return async (work) => {
    const userId = await getSessionUserId();
    if (!userId) unauthorized();
    pinned ??= (await getWorkspaces().activeWorkspace(userId)) ?? undefined;
    if (!pinned) forbidden();
    annotateSpan({ 'workspace.id': pinned });
    try {
      return await getWorkspaces().withWorkspace(await sessionOf(userId), pinned, unlessPaused(work));
    } catch (error) {
      await refused(error);
      throw error;
    }
  };
}

/**
 * Wraps a server action or route handler: validate the input with `input` (AGENTS.md 3.7), open the active workspace's
 * context, `authorize(action, resource)`, then run `handler`. A refusal renders the 403 page ("You do not have access
 * to this. Ask your workspace admin.", or "This workspace is paused." when the workspace is suspended, AIV-P2-037). For a job-scoped action `resource` loads the job of the stored record through
 * `ctx.tx`; it must never take the job id from the request, or a grant on one job would open another job's records.
 */
export function workspaceAction<Input, Result>(
  action: Action,
  handler: (ctx: WorkspaceContext, input: Input) => Promise<Result>,
  options: {
    input: z.ZodType<Input>;
    /** Undefined names no job, as leaving `resource` out does. */
    resource?: (ctx: WorkspaceContext, input: Input) => Promise<JobResource | undefined>;
  },
): (input: Input) => Promise<Result> {
  return (raw) =>
    withSpan(`action ${action}`, async () => {
      const input = options.input.parse(raw);
      const result = await inActiveWorkspace(async (ctx) => {
        // With no job named this is the role's gate, as it always was for a recruiter: for one in a group it says so
        // (ADR-029 point 11), and the handler's use cases check the stored record's job.
        const resource = (await options.resource?.(ctx, input)) ?? (ctx.reach && JOBS_IN_REACH);
        await getWorkspaces().authorize(ctx, action, resource);
        return handler(ctx, input);
      });
      if (!result) forbidden();
      return result.value;
    });
}

/**
 * The name of the agency client a job is for ("Client: Falcon Pay"), archived or not; null for a job with no client,
 * and for hiring owners and interviewers, who may not list clients (`client.manage`).
 */
export const clientName = async (ctx: WorkspaceContext, clientId: string | null): Promise<string | null> =>
  clientId && recruits(ctx.role)
    ? ((await getWorkspaces().listClients(ctx)).find((c) => c.id === clientId)?.name ?? null)
    : null;

/**
 * The signed-in member as the shell shows them, with the workspace's status (a suspended one shows the paused page), or
 * null when they belong to no workspace yet. Once per request.
 */
export const currentMembership = cache(async () => {
  // A suspended workspace's member is still told its name and status: the paused page needs them.
  const result = await openActiveWorkspace(async (ctx) => ({
    userId: ctx.userId,
    role: ctx.role,
    workspace: await getWorkspaces().getWorkspace(ctx),
  }));
  if (!result) return null;
  const { userId, role, workspace } = result.value;
  const user = await getIdentity().getUser(userId);
  if (!user || !workspace) forbidden();
  return {
    name: user.displayName ?? user.email,
    role,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    synthetic: workspace.synthetic,
    status: workspace.status,
    // AIV-P5-057: admins are told their trial ended, and nobody else; nothing is locked by it. Never in the pilot.
    trialEnded: isAdmin(role) && !pilotMode() && trialEnded(workspace.trialEndsOn, clock()),
  };
});

/**
 * The operator's reason members are shown for why the active workspace takes no work: suspended (AIV-P2-037) or not
 * approved (AIV-P2-039); null for any other status, and for a suspension recorded before members were shown reasons.
 * Read from the workspace's own audit log, inside its scope, after the membership check.
 */
export async function operatorReason(): Promise<string | null> {
  const member = await currentMembership();
  if (member?.status !== 'rejected' && member?.status !== 'suspended') return null;
  const entries = await createAudit(getDb()).listOperatorEntries(member.workspaceId);
  if (member.status === 'rejected') return entries.findLast((e) => e.action === 'workspace.rejected')?.note ?? null;
  const last = entries.findLast((e) => e.action === 'workspace.suspended');
  return (last?.after?.reasonForMembers && last.note) || null;
}
