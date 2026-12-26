import 'server-only';
import { hoursFrom } from '@credalent/workspaces';
import { helperName } from '@/features/support/domain/help.ts';
import { getIdentity } from '@/server/auth';
import { clock } from '@/server/clock';
import { getSupportAccess } from '@/server/supportAccess';
import { currentMembership, inActiveWorkspace } from '@/server/workspace';
import type { AccessRequestView } from '../domain/supportAccess.ts';

/**
 * The newest support access request of the signed-in admin's workspace; null for anyone else, or with none. Reading it
 * needs no second factor; answering it does (the actions).
 */
export async function loadSupportAccess(): Promise<(AccessRequestView & { supportRequestId: string | null }) | null> {
  const member = await currentMembership();
  if (member?.role !== 'admin') return null;
  const found = (await inActiveWorkspace((ctx) => getSupportAccess().member.view(ctx)))?.value;
  if (!found) return null;
  const operator = await getIdentity().getUser(found.operatorId);
  const name = operator?.displayName?.trim();
  return {
    id: found.id,
    status: found.status,
    who: helperName(name && !name.includes('@') ? name : null),
    reason: found.reason,
    requestedAt: found.requestedAt,
    until: found.expiresAt,
    wouldEnd: hoursFrom(clock()),
    workspace: member.workspaceName,
    supportRequestId: found.supportRequestId,
  };
}
