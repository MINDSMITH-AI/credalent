import 'server-only';
import { PackError } from '@credalent/decisions';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getDecisions } from '@/server/decisions';
import { getInterviews } from '@/server/interviews';
import { mayHire } from '../domain/pack.ts';

/**
 * Refuses "Hire" for a candidate with no submitted Round 2 scorecard on the pack's job (AIV-P1-785), whatever the page
 * showed. Who may record is the decisions module's own check, after this.
 */
export async function assertMayHire(ctx: WorkspaceContext, packId: string, candidateIds: readonly string[]) {
  if (candidateIds.length === 0) return;
  const pack = await getDecisions().getPack(ctx, packId);
  if (!pack) throw new PackError('pack_not_found');
  const held = (await getInterviews().listInterviews(ctx, 'completed')).filter((i) => i.jobId === pack.jobId);
  for (const id of candidateIds)
    if (!mayHire(held.filter((i) => i.candidateId === id).map((i) => i.round))) throw new PackError('not_advanced');
}
