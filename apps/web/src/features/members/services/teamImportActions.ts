'use server';

import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { readSheetCells } from '@credalent/intake/composition';
import { log } from '@credalent/observability';
import {
  invitationExpiry,
  listRole,
  TeamImportError,
  type ListedPerson,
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
  LIST_MAX,
  LIST_MAX_BYTES,
  sendListSchema,
  type BringResult,
  type FixRowInput,
  type ListError,
  type ListRefusal,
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

// 500 people are a few hundred KB of XML; the rest of 5 MB is formatting. The web app has 1 GB for everyone.
// One row more than a list holds, for the column names.
const LIST_LIMITS = { unpacked: 5 * 1024 * 1024, rows: LIST_MAX + 1, skipBlank: true } as const;

/** The people in an uploaded file, or why it cannot be used. */
async function peopleIn(
  file: FormDataEntryValue | null,
): Promise<{ fileName: string; people: ListedPerson[] } | { error: ListRefusal }> {
  if (!(file instanceof File)) return { error: 'unsupported' };
  const type = listType(file.name);
  if (!type) return { error: 'unsupported' };
  if (file.size > LIST_MAX_BYTES) return { error: 'tooLarge' };
  if (file.size === 0) return { error: 'empty' };
  const cells = await readSheetCells(Buffer.from(await file.arrayBuffer()), type, LIST_LIMITS);
  if (cells === 'unreadable') return { error: 'unsupported' };
  const read = readTeamList(cells);
  return 'error' in read ? read : { fileName: file.name, people: read.people };
}

/**
 * "Bring the list": the file is read in memory and never kept; only its rows are stored, in place of the list there.
 * The caller's right is asked before the file is opened. Nobody is invited.
 */
export async function bringList(form: FormData): Promise<BringResult> {
  const allowed = await step('members-list-bring', (ctx) => getWorkspaces().authorize(ctx, 'member.invite'));
  if (!allowed.ok) return allowed;
  // Read with no transaction open: a file takes a while, and the pool has few connections.
  const read = await peopleIn(form.get('file'));
  if ('error' in read) return { ok: false, error: read.error };
  // Asks for the right again, in the transaction that stores.
  const done = await step('members-list-bring', (ctx) => getTeamImport().bring(ctx, read));
  if (!done.ok) return done;
  revalidatePath(PAGE, 'layout');
  return { ok: true };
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
 * Where no email leaves: each person invited in a transaction of their own, and their links. Whoever cannot be invited
 * stays in the list and says so. When the sender may no longer add people, or nothing can be stored, it stops with the
 * links made so far.
 * shortcut: all in this one request (500 at most); send in parts from the page if a list this long is ever sent where no
 * email leaves.
 */
async function makeLinks(rowIds: readonly string[]): Promise<{ links: InviteLink[]; stopped?: true }> {
  const links: InviteLink[] = [];
  for (const rowId of rowIds) {
    try {
      const made = await step('members-list-link', (ctx) => getTeamImport().invite(ctx, rowId));
      if (made.ok && made.value?.token)
        links.push({
          email: made.value.invitation.email,
          expiresAt: made.value.invitation.expiresAt.toISOString(),
          path: `/invite${inviteQuery(made.value.token)}`,
        });
      if (made.ok) continue;
      const kept = await step('members-list-link', (ctx) => getTeamImport().giveUp(ctx, rowId));
      if (!kept.ok) return { links, stopped: true };
    } catch {
      // `step` throws only the refusals that would leave this page (403, signed out), and the links with it.
      return { links, stopped: true };
    }
  }
  return { links };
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
  if (started.value.emailed) {
    revalidatePath(PAGE, 'layout');
    return { ok: true, links: null };
  }
  const made = await makeLinks(started.value.ids);
  // Not once it stopped: after a refusal the page read again is the 403 page, and the links made so far go with it.
  if (!made.stopped) revalidatePath(PAGE, 'layout');
  return { ok: true, ...made };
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
