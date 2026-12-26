import 'server-only';
import { personLabel } from '@credalent/identity';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getWorkspaces } from '@/server/workspace';
import type { HandOverCard } from '../domain/members.ts';

/**
 * "Hand over the workspace" for the signed-in owner or admin (`member.invite` in the module; anyone else gets
 * `ForbiddenError`): who the owner is, and the one step this person may take. Names only, read in the context's
 * transaction.
 */
export async function loadHandOver(ctx: WorkspaceContext): Promise<HandOverCard> {
  const workspaces = getWorkspaces();
  const { handOver, canAccept, canUndo, undoEnds } = await workspaces.getHandOver(ctx);
  const members = (await workspaces.listMembers(ctx)).filter((m) => m.status === 'active');
  const nameOf = async (userId: string | undefined) => {
    const user = userId ? await getIdentity().getUser(userId, ctx) : null;
    return user ? personLabel(user) : null;
  };
  const owner = members.find((m) => m.role === 'owner')?.userId;
  const mine = ctx.role === 'owner' && handOver?.fromUserId === ctx.userId ? handOver : null;
  const step =
    ctx.role === 'owner'
      ? mine?.status === 'asked'
        ? 'asked'
        : mine?.status === 'ended'
          ? 'ended'
          : 'choose'
      : canAccept
        ? 'accept'
        : canUndo
          ? 'undo'
          : 'none';
  const admins = ctx.role === 'owner' ? members.filter((m) => m.role === 'admin') : [];
  return {
    owner: await nameOf(owner),
    step,
    person:
      step === 'asked' || step === 'ended' || step === 'undo'
        ? await nameOf(handOver?.toUserId)
        : step === 'accept'
          ? await nameOf(handOver?.fromUserId)
          : null,
    admins: await Promise.all(admins.map(async (m) => ({ value: m.userId, label: (await nameOf(m.userId)) ?? '' }))),
    undoEnds: step === 'undo' && undoEnds ? undoEnds.toISOString() : null,
  };
}
