'use server';

import { log } from '@credalent/observability';
import { WorkspaceError, type WorkspaceContext, type WorkspaceErrorCode } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { getIdentity } from '@/server/auth';
import { refusedToNoAccess } from '@/server/noAccess';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import {
  answerJoinSchema,
  switchJoinSchema,
  type AnswerJoinInput,
  type JoinError,
  type JoinResult,
} from '../domain/join.ts';
import { assertOwnJobs, placeLock } from './teamRules.ts';

const ERRORS: Partial<Record<WorkspaceErrorCode, JoinError>> = {
  jobs_required: 'jobsRequired',
  client_not_found: 'jobsRequired',
  join_request_invalid: 'gone',
  already_member: 'gone',
  join_public_domain: 'publicEmail',
};

/**
 * Runs one change as the owner or an admin of the active workspace (`member.invite`, asked before anything is read or
 * claimed; anyone else gets the 403 page) in one transaction. The module asks again and audits it last.
 */
async function changeJoin(change: (ctx: WorkspaceContext) => Promise<JoinResult>): Promise<JoinResult> {
  let result: Awaited<ReturnType<typeof inActiveWorkspace<JoinResult>>>;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces().authorize(ctx, 'member.invite');
      return change(ctx);
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    const known = error instanceof WorkspaceError ? ERRORS[error.code] : undefined;
    // Answered, ended or lapsed meanwhile: the list is read again without it.
    if (known === 'gone') revalidatePath('/app/settings', 'layout');
    if (known) return { ok: false, error: known };
    log.error(
      // The name only: an error's detail can repeat a name or an address (AGENTS.md 1.2).
      { area: 'members-join', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'join change failed',
    );
    return { ok: false, error: 'failed' };
  }
  if (!result) redirect(NO_ACCESS);
  if (result.value.ok) revalidatePath('/app/settings', 'layout');
  return result.value;
}

/**
 * "Turn on" and "Turn off" of "Let colleagues join by themselves" (AIV-P2-218). The domain is the one of the admin's own
 * verified email, read from identity: the browser sends only on or off.
 */
export async function switchJoin(raw: { on: boolean }): Promise<JoinResult> {
  const input = switchJoinSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  return changeJoin(async (ctx) => {
    if (!input.data.on) await getWorkspaces().turnOffJoin(ctx);
    else {
      const user = await getIdentity().getUser(ctx.userId, ctx);
      await getWorkspaces().turnOnJoin(ctx, user?.email ?? '');
    }
    return { ok: true };
  });
}

/**
 * "Yes" with a role and its jobs, or "No", to one request (AIV-P2-218). Yes adds the person under the rules of an
 * invitation: never as the owner, a place claimed for a role that uses one, and only this workspace's jobs.
 */
export async function answerJoin(raw: AnswerJoinInput): Promise<JoinResult> {
  const input = answerJoinSchema.safeParse(raw);
  if (!input.success)
    return { ok: false, error: input.error.issues.some((i) => i.path[0] === 'jobIds') ? 'jobsRequired' : 'failed' };
  return changeJoin(async (ctx) => {
    if (input.data.answer === 'no') {
      await getWorkspaces().declineJoinRequest(ctx, input.data.requestId);
      return { ok: true };
    }
    const { requestId, role, jobIds, clientIds } = input.data;
    await assertOwnJobs(ctx, jobIds);
    // shortcut: the place before the member's row, where a role change takes the rows first: with someone removed before,
    // the two at one moment can deadlock and one is refused, nothing half-written; hold the members first if it is seen.
    const lock = await placeLock(ctx, role);
    if (lock) return { ok: false, ...lock };
    await getWorkspaces().acceptJoinRequest(
      ctx,
      requestId,
      { role, jobIds, clientIds },
      async (userId) => (await getIdentity().getUser(userId, ctx))?.email ?? null,
    );
    return { ok: true };
  });
}
