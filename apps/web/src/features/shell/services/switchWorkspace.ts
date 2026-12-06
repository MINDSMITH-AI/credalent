'use server';

import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { DESK } from '@/features/sign-in/domain/signIn.ts';
import { getSessionUserId } from '@/server/auth';
import { sessionEntry } from '@/server/publicEntry';
import { getWorkspaces } from '@/server/workspace';

/** The 403 page at a path that names no workspace (app/(recruiter)/app/no-access). */
const NO_ACCESS = '/app/no-access';

/**
 * Session only: the target is the workspace being switched to, not the one open, so there is no role to check here.
 * The module re-checks that the signed-in user (never an id from the browser) is an active member of it; a refusal is
 * the 403 page and keeps the current workspace (AIV-P1-055). The browser keeps nothing about either workspace.
 * A refusal redirects to the 403 page rather than calling forbidden(): neither caller (a form action, an unawaited
 * startTransition) renders the 403 page for a rejected action, but both follow an action's redirect (AIV-P1-298).
 */
export const switchWorkspace = sessionEntry(
  'switches the signed-in user to one of their own active memberships, re-checked by the module',
  async (workspaceId: string): Promise<void> => {
    const userId = await getSessionUserId();
    if (!userId) redirect('/sign-in');
    const target = z.uuid().safeParse(workspaceId);
    if (!target.success) redirect(NO_ACCESS);
    try {
      await getWorkspaces().switchWorkspace({ userId }, target.data);
    } catch (error) {
      if (error instanceof ForbiddenError) redirect(NO_ACCESS);
      throw error;
    }
    // The layout at this path rendered the other workspace; drop it so My desk renders the new one.
    revalidatePath(DESK, 'layout');
    redirect(DESK);
  },
);
