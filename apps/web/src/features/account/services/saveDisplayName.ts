'use server';

import { revalidatePath } from 'next/cache';
import { getIdentity } from '@/server/auth';
import { getAudit } from '@/server/operator';
import { workspaceAction } from '@/server/workspace';
import { displayNameInput } from '../domain/profile.ts';

/**
 * "Save" on Your account (AIV-P1-382): every role, their own name only (`member.self`). The user is the session's
 * (`ctx.userId`), never a field of the request, so nobody renames another person. The name changes in the request's
 * transaction, then `member.display_name_changed` is audited last, with the user id and never the name (AGENTS.md 1.2);
 * if the audit fails the name stays as it was. Every screen that names a person reads it, so the layout is refreshed.
 */
export const saveDisplayName = workspaceAction(
  'member.self',
  async (ctx, { displayName }): Promise<string> => {
    // SAFETY: the target is ctx.userId, the session's user; the input has no user id to substitute.
    await getIdentity().setDisplayName(ctx.userId, displayName, { tx: ctx.tx });
    await getAudit().record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      {
        action: 'member.display_name_changed',
        subject: { type: 'member', id: ctx.userId },
        after: { field: 'displayName' },
      },
    );
    // shortcut: the display name is global to the person, but this audit entry lands only in the workspace where it was
    // changed; other workspaces' trails do not show it. Upgrade when a per-person audit view exists.
    revalidatePath('/app', 'layout');
    return displayName.trim();
  },
  { input: displayNameInput },
);
