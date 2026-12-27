import 'server-only';
import { isAdmin, SUPPORT_ACCESS_HOURS } from '@credalent/workspaces';
import { helperName } from '@/features/support/domain/help.ts';
import { getIdentity } from '@/server/auth';
import { getSupportAccess, isOperator } from '@/server/supportAccess';
import { currentMembership, inActiveWorkspace } from '@/server/workspace';
import type { AccessRequestView } from '../domain/supportAccess.ts';

/**
 * The newest support access request of the signed-in admin's workspace; null for anyone else, or with none. Reading it
 * needs no second factor; answering it does (the actions).
 */
export async function loadSupportAccess(): Promise<(AccessRequestView & { supportRequestId: string | null }) | null> {
  const member = await currentMembership();
  if (!member || !isAdmin(member.role)) return null;
  const read = (
    await inActiveWorkspace(async (ctx) => {
      const found = await getSupportAccess().member.view(ctx);
      return found && { found, operatorSelf: await isOperator(ctx.userId, ctx.tx) };
    })
  )?.value;
  if (!read) return null;
  const { found, operatorSelf } = read;
  const operator = await getIdentity().getUser(found.operatorId);
  const name = operator?.displayName?.trim();
  return {
    id: found.id,
    status: found.status,
    who: helperName(name && !name.includes('@') ? name : null),
    reason: found.reason,
    requestedAt: found.requestedAt,
    until: found.expiresAt,
    hours: SUPPORT_ACCESS_HOURS,
    operatorSelf,
    workspace: member.workspaceName,
    supportRequestId: found.supportRequestId,
  };
}
