import 'server-only';
import { personLabel } from '@credalent/identity';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getWorkspaces } from '@/server/workspace';
import type { HandOverCard } from '../domain/members.ts';

/**
 * "Hand over the workspace" for the signed-in owner or admin (`member.invite` in the module; anyone else gets
 * `ForbiddenError`): who the owner is, and the one step this person may take; null while the workspace has no owner.
 * Names only, read in the context's transaction.
 */
export async function loadHandOver(ctx: WorkspaceContext): Promise<HandOverCard | null> {
  const workspaces = getWorkspaces();
  const members = (await workspaces.listMembers(ctx)).filter((m) => m.status === 'active');
  const owner = members.find((m) => m.role === 'owner')?.userId;
  // A workspace made before the owner role has none yet (ADR-029 point 10): nothing to hand over, so no card.
  if (!owner) return null;
  const { handOver, canAccept, canUndo, undoEnds, undoOpen } = await workspaces.getHandOver(ctx);
  const nameOf = async (userId: string | undefined) => {
    const user = userId ? await getIdentity().getUser(userId, ctx) : null;
    return user ? personLabel(user) : null;
  };
  const mine = ctx.role === 'owner' && handOver?.fromUserId === ctx.userId ? handOver : null;
  const step =
    ctx.role === 'owner'
      ? undoOpen
        ? 'wait'
        : mine?.status === 'asked'
          ? 'asked'
          : mine?.status === 'ended'
            ? 'ended'
            : 'choose'
      : canAccept
        ? 'accept'
        : canUndo
          ? 'undo'
          : 'none';
  const admins = ctx.role === 'owner' && step !== 'wait' ? members.filter((m) => m.role === 'admin') : [];
  return {
    owner: (await nameOf(owner)) ?? '',
    step,
    person:
      step === 'asked' || step === 'ended' || step === 'undo'
        ? await nameOf(handOver?.toUserId)
        : step === 'accept' || step === 'wait'
          ? await nameOf(handOver?.fromUserId)
          : null,
    admins: await Promise.all(admins.map(async (m) => ({ value: m.userId, label: (await nameOf(m.userId)) ?? '' }))),
    undoEnds: (step === 'undo' || step === 'wait') && undoEnds ? undoEnds.toISOString() : null,
  };
}
