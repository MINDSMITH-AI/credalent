import 'server-only';
import { zonedToUtc } from '@credalent/i18n/zone';
import type { WorkspaceContext } from '@credalent/workspaces';
import { clock } from '@/server/clock';
import { planUsage } from '@/server/features';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import { nextMonth, planUsageView, type PlanUsageView } from '../domain/planUsage.ts';

/**
 * The plan page's data (AIV-P5-080), for the workspace's owner alone (`workspace.plan`, ADR-029 point 9; anyone else
 * gets `ForbiddenError`, the 403 page). Null in the pilot, which has no such page.
 */
export async function loadPlanUsage(ctx: WorkspaceContext): Promise<PlanUsageView | null> {
  await getWorkspaces().authorize(ctx, 'workspace.plan');
  const plan = await planUsage(ctx);
  if (!plan) return null;
  const timeZone = await workspaceTimeZone(ctx);
  const now = clock();
  return planUsageView(plan, {
    workspaceId: ctx.workspaceId,
    restartsAt: zonedToUtc(nextMonth(now, timeZone), '00:00', timeZone) ?? now,
  });
}
