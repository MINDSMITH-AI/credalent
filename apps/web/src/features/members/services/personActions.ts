'use server';

import { log } from '@credalent/observability';
import { WorkspaceError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { getIdentity } from '@/server/auth';
import { refusedToNoAccess } from '@/server/noAccess';
import { getAudit } from '@/server/operator';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import {
  pausePersonSchema,
  removePersonSchema,
  signOutPersonSchema,
  type PausePersonInput,
  type PauseResult,
  type RemovePersonInput,
  type RemoveResult,
} from '../domain/person.ts';
import { RemovalRefused, removeMember } from './removeMember.ts';

/** A refusal the 403 page answers: the owner, oneself, or someone who is not in this workspace. */
const refused = (error: unknown) =>
  error instanceof WorkspaceError && (error.code === 'forbidden' || error.code === 'not_found');

const logFailure = (area: string, error: unknown) =>
  // The name only: an error's detail can repeat a name or an address (AGENTS.md 1.2).
  log.error({ area, 'error.type': error instanceof Error ? error.name : 'unknown' }, 'person change failed');

/**
 * "Hand over and remove" and "Remove from team" (AIV-P2-213), from the person's confirm in the preview: the open work
 * goes to who was chosen and the access ends, in one transaction (`removeMember`). The owner and admins only
 * (`member.invite`); anyone else, and the owner, oneself or another workspace's person as target, gets the 403 page.
 */
export async function removeFromTeam(raw: RemovePersonInput): Promise<RemoveResult> {
  const input = removePersonSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces().authorize(ctx, 'member.invite');
      await removeMember(ctx, input.data);
      return true;
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (error instanceof RemovalRefused) return error.answer;
    if (refused(error)) redirect(NO_ACCESS);
    if (error instanceof WorkspaceError && error.code === 'undo_open') return { ok: false, error: 'undoOpen' };
    logFailure('members-remove', error);
    return { ok: false, error: 'failed' };
  }
  if (!result) redirect(NO_ACCESS);
  // Every page that names who holds a job, an interview or a request.
  revalidatePath('/app', 'layout');
  return { ok: true };
}

/**
 * "Pause access" and "Resume access" (AIV-P2-212): the person is refused in this workspace from their next request, or
 * works here again as before. Audited last, in the one transaction. Who may: as `removeFromTeam`.
 */
export async function pausePerson(raw: PausePersonInput): Promise<PauseResult> {
  const input = pausePersonSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  const { userId, intent } = input.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces()[intent === 'pause' ? 'pauseMember' : 'resumeMember'](ctx, userId);
      return true;
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (refused(error)) redirect(NO_ACCESS);
    if (error instanceof WorkspaceError && error.code === 'undo_open') return { ok: false, error: 'undoOpen' };
    if (error instanceof WorkspaceError && error.code === 'access_changed') return { ok: false, error: 'changed' };
    logFailure(`members-${intent}`, error);
    return { ok: false, error: 'failed' };
  }
  if (!result) redirect(NO_ACCESS);
  // Every page that offers people for work.
  revalidatePath('/app', 'layout');
  return { ok: true };
}

/**
 * "Sign out everywhere" for one person (AIV-P2-212): every Credalent session of theirs, in every workspace, is refused
 * from its next request; they can sign in again. Audited last, in the one transaction. Who may: as `removeFromTeam`.
 */
export async function signOutPerson(raw: { userId: string }): Promise<{ ok: boolean }> {
  const input = signOutPersonSchema.safeParse(raw);
  if (!input.success) return { ok: false };
  const { userId } = input.data;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      // SAFETY: only a person of this workspace, never the owner or oneself: it reaches their other workspaces too.
      await getWorkspaces().holdPerson(ctx, userId);
      await getIdentity().revokeSessions(userId, ctx);
      await getAudit().record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        { action: 'member.signed_out', subject: { type: 'member', id: userId } },
      );
      return true;
    });
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (refused(error)) redirect(NO_ACCESS);
    logFailure('members-sign-out', error);
    return { ok: false };
  }
  if (!result) redirect(NO_ACCESS);
  revalidatePath('/app/settings', 'layout');
  return { ok: true };
}
