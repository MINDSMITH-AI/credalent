import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getOAuth } from '@/server/oauth';
import { getAudit } from '@/server/operator';
import { getOutlook } from '@/server/outlook';
import { getTeams } from '@/server/teams';

/**
 * Ends what a person may no longer hold here, in the caller's transaction: their ChatGPT and Claude connections
 * (AIV-P1-225, ADR-029 point 9) and their own Microsoft Teams (AIV-P1-198) and Outlook (AIV-P2-173) connections to this
 * workspace, each audited
 * with why, after the writes.
 * An assistant's grant is the person's, not the workspace's, so it goes even when they belong to another workspace: they
 * connect again from there. Their other workspaces cannot be read inside this one's transaction (ADR-005 point 4).
 */
export async function endConnections(
  ctx: WorkspaceContext,
  userId: string,
  why: 'membership_ended' | 'role_changed',
): Promise<void> {
  const grants = await getOAuth().revokeGrantsOf(userId, ctx);
  await getTeams().endTeamsConnection(ctx, userId, why);
  // shortcut: the Outlook subscriptions it returns are not removed here, after commit, so Microsoft announces to a
  // link that no longer exists until they lapse (6 days at most); queue their removal if that noise matters.
  await getOutlook().endOutlookConnection(ctx, userId, why);
  for (const grantId of grants)
    await getAudit().record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      {
        action: 'connector.grant_revoked',
        subject: { type: 'member', id: userId },
        note: why,
        after: { grantId },
      },
    );
}
