'use server';

import { log } from '@credalent/observability';
import { WorkspaceError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { DESK } from '@/features/sign-in/domain/signIn.ts';
import { getIdentity, getSessionUserId } from '@/server/auth';
import { clock } from '@/server/clock';
import { sessionEntry } from '@/server/publicEntry';
import { windowLimiter } from '@/server/rateLimit';
import { getWorkspaces } from '@/server/workspace';
import type { AskResult } from '../domain/join.ts';

const askSchema = z.strictObject({ workspaceId: z.uuid() });
// Asking again after a "No" is allowed, so a person gets 5 an hour. Per person, not per address: a session is needed.
// shortcut: per replica and in memory (rateLimit.ts); move it with the other limits when the edge has one.
const allow = windowLimiter(5, 60 * 60_000);

/**
 * "Ask to join Meridian Talent" on the no-workspace page (AIV-P2-218). Session only: the person has no workspace, and
 * this gives them none; it stores a request the owner or an admin answers. The domain is that of the signed-in user's
 * verified email (from identity, never the form). A workspace they are not offered, another domain's and one that does
 * not exist all answer the same "failed", so nothing says who uses Credalent.
 */
export const askToJoin = sessionEntry(
  "asks to join a workspace that turned it on for the domain of the signed-in user's own verified email",
  async (raw: z.input<typeof askSchema>): Promise<AskResult> => {
    const userId = await getSessionUserId();
    if (!userId) redirect('/sign-in');
    const input = askSchema.safeParse(raw);
    if (!input.success) return { error: 'failed' };
    if (!allow(userId, clock().getTime())) return { error: 'tooMany' };
    // Only someone with no workspace asks, as they are the only ones offered it.
    if (await getWorkspaces().activeWorkspace(userId)) redirect(NO_ACCESS);
    const user = await getIdentity().getUser(userId);
    if (!user) redirect(NO_ACCESS);
    try {
      await getWorkspaces().askToJoin({ userId, email: user.email }, input.data.workspaceId);
    } catch (error) {
      const code = error instanceof WorkspaceError ? error.code : null;
      // Asked already, in another tab: the page read again says it is waiting.
      if (code !== 'join_already_asked') {
        if (code !== 'join_not_offered')
          // The name only: an error can quote the address (AGENTS.md 1.2).
          log.error(
            { area: 'members-ask-to-join', 'error.type': error instanceof Error ? error.name : 'unknown' },
            'ask to join failed',
          );
        return { error: 'failed' };
      }
    }
    revalidatePath(DESK, 'layout');
    return { error: null };
  },
);
