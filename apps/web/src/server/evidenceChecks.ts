import 'server-only';
import { readCheckedSinceAsSystem } from '@credalent/evidence/composition';
import { readApplicationStageAsSystem } from '@credalent/intake/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getUsage } from './entitlements';

// Apart from features.ts, so only a caller that asks this loads the evidence module.
/**
 * Whether checking this person for this job would use one of the quota (owner, 23 Dec 2026): an application's first
 * check only. A re-run (of a check made before the meter existed too), and someone who did not apply, use none.
 * Authorise first.
 */
export async function usesEvidenceCheck(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<boolean> {
  const application = await readApplicationStageAsSystem(ctx.tx, ctx.workspaceId, candidateId, jobId);
  if (!application) return false;
  if (await readCheckedSinceAsSystem(ctx.tx, ctx.workspaceId, candidateId, jobId, application.receivedAt)) return false;
  return !(await getUsage().counted(ctx.workspaceId, 'evidence.checks', application.id));
}
