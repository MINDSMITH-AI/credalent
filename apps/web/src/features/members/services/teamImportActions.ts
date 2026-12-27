'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { readSheetCells } from '@credalent/intake/composition';
import { log } from '@credalent/observability';
import {
  invitationExpiry,
  listRole,
  TeamImportError,
  type ListRole,
  type PreparedEmails,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { clock } from '@/server/clock';
import { refusedToNoAccess } from '@/server/noAccess';
import { getNotifications, senderFor } from '@/server/notifications';
import { getSupport } from '@/server/support';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { inviteQuery } from '../domain/accept.ts';
import type { InviteLink } from '../domain/members.ts';
import {
  askPlacesSchema,
  fixRowSchema,
  LIST_MAX_BYTES,
  sendListSchema,
  type BringResult,
  type FixRowInput,
  type ListError,
  type ListResult,
  type SendListInput,
  type SendListResult,
} from '../domain/teamImport.ts';
import { listType, readTeamList } from '../domain/teamList.ts';
import { getTeamImport } from './teamImport.ts';

// "Add many at once" (AIV-P2-210, AIV-P2-211): the owner and admins (`member.invite`, asked by every use case; anyone
// else gets the 403 page). No name, email or file name reaches a log, a URL or the outbox.

const PAGE = '/app/settings/members';

/** Runs one step in the active workspace; a refusal is its code, anything else rolls back and reads "failed". */
async function step<T>(
  area: string,
  run: (ctx: WorkspaceContext) => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: ListError }> {
  let result;
  try {
    result = await inActiveWorkspace(run);
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    if (error instanceof TeamImportError)
      return { ok: false, error: error.code === 'too_many' ? 'failed' : error.code };
    // The name only: an error's detail can repeat an address (AGENTS.md 1.2).
    log.error({ area, 'error.type': error instanceof Error ? error.name : 'unknown' }, 'team list change failed');
    return { ok: false, error: 'failed' };
  }
  if (!result) redirect(NO_ACCESS);
  return { ok: true, value: result.value };
}

/**
 * "Bring the list": the file is read in memory and never kept; only its rows are stored, in place of the list there.
 * The caller's right is asked before the file is opened. Nobody is invited.
 */
export async function bringList(form: FormData): Promise<BringResult> {
  const done = await step('members-list-bring', async (ctx): Promise<BringResult> => {
    await getWorkspaces().authorize(ctx, 'member.invite');
    const file = form.get('file');
    if (!(file instanceof File)) return { ok: false, error: 'unsupported' };
    const type = listType(file.name);
    if (!type) return { ok: false, error: 'unsupported' };
    if (file.size > LIST_MAX_BYTES) return { ok: false, error: 'tooLarge' };
    if (file.size === 0) return { ok: false, error: 'empty' };
    const cells = await readSheetCells(Buffer.from(await file.arrayBuffer()), type);
    if (cells === 'unreadable') return { ok: false, error: 'unsupported' };
    const read = readTeamList(cells);
    if ('error' in read) return { ok: false, error: read.error };
    await getTeamImport().bring(ctx, { fileName: file.name, people: read.people });
    return { ok: true };
  });
  if (!done.ok) return done;
  if (done.value.ok) revalidatePath(PAGE, 'layout');
  return done.value;
}

/** One row's fix: the corrected email, the role, no group, or leaving the person out. */
export async function fixListRow(raw: FixRowInput): Promise<ListResult> {
  const input = fixRowSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  const done = await step('members-list-fix', (ctx) => getTeamImport().fix(ctx, input.data));
  // Also after a refusal: the page then shows the list as it is now.
  revalidatePath(PAGE, 'layout');
  return done.ok ? { ok: true } : done;
}

/** The invitation email of each role in the send, rendered and sealed here, as the worker renders no email. */
async function prepared(ctx: WorkspaceContext, roles: ReadonlySet<ListRole>): Promise<PreparedEmails | null> {
  const email = getNotifications();
  if (!email) return null;
  const { invitationDays } = await getWorkspaces().getSettings(ctx);
  const sender = await senderFor(ctx);
  const emails: PreparedEmails = {};
  for (const role of roles)
    emails[role] = await email.notifications.prepareEmail(ctx, {
      template: 'member-invitation',
      sender,
      data: (token) => ({
        role,
        scope: null,
        // The day the link stops, counted from this confirm: the worker makes the link moments later, so never too late.
        expiresAt: invitationExpiry(clock(), invitationDays),
        link: `${email.origin}/invite${inviteQuery(token)}`,
      }),
    });
  return emails;
}

/**
 * "Send 9 invitations", only from the person's confirm in the preview: exactly the rows it named, or nobody. The worker
 * makes each invitation and its email. Where no email leaves, each is made here instead, one transaction a person, and
 * its link is returned once to copy.
 */
export async function sendList(raw: SendListInput): Promise<SendListResult> {
  const input = sendListSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  const { listId, rowIds } = input.data;
  const chosen = new Set(rowIds);
  const started = await step('members-list-send', async (ctx) => {
    const rows = (await getTeamImport().read(ctx))?.rows.filter((row) => chosen.has(row.id)) ?? [];
    const roles = new Set(rows.map((row) => listRole(row.role)).filter((role) => role !== null));
    const emails = await prepared(ctx, roles);
    await getTeamImport().start(ctx, { listId, rowIds, emails });
    // In list order, as the worker takes them.
    return { emailed: emails !== null, ids: rows.map((row) => row.id) };
  });
  if (!started.ok) {
    revalidatePath(PAGE, 'layout');
    return started;
  }
  let links: InviteLink[] | null = null;
  if (!started.value.emailed) {
    links = [];
    // shortcut: every link is made in this one request, a transaction each (500 at most); send in parts from the page if
    // a list this long is ever sent where no email leaves.
    for (const rowId of started.value.ids) {
      const made = await step('members-list-link', (ctx) => getTeamImport().invite(ctx, rowId));
      if (made.ok && made.value?.token)
        links.push({
          email: made.value.invitation.email,
          expiresAt: made.value.invitation.expiresAt.toISOString(),
          path: `/invite${inviteQuery(made.value.token)}`,
        });
      else if (!made.ok) await step('members-list-link', (ctx) => getTeamImport().giveUp(ctx, rowId));
    }
  }
  revalidatePath(PAGE, 'layout');
  return { ok: true, links };
}

/**
 * "Ask for 3 more places": one support request with the number, from the person who pressed it; the request itself
 * holds the workspace's id. No name or email of the list is in it, and a list asks once.
 */
export async function askForPlaces(raw: { listId: string }): Promise<ListResult> {
  const input = askPlacesSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: 'failed' };
  const done = await step('members-list-places', async (ctx) => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    await getTeamImport().askForPlaces(ctx, input.data.listId, (places, requestKey) =>
      getSupport().create(ctx, {
        // The list's own id: a second ask from it finds the first request.
        requestKey,
        subject: 'account',
        title: t('members.import.request.title', { places }),
        text: t('members.import.request.text', { places, workspaceId: ctx.workspaceId }),
        stuck: 'slow',
        context: { page: `${PAGE}/import` },
      }),
    );
  });
  revalidatePath(PAGE, 'layout');
  return done.ok ? { ok: true } : done;
}
