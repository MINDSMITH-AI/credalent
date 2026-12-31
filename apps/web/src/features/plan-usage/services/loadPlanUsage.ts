import 'server-only';
import { zonedToUtc } from '@credalent/i18n/zone';
import type { FeatureKey } from '@credalent/billing';
import type { WorkspaceContext } from '@credalent/workspaces';
import { clock } from '@/server/clock';
import { planUsage } from '@/server/features';
import { getOutlook } from '@/server/outlook';
import { getTeams } from '@/server/teams';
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
  const restartsAt = zonedToUtc(nextMonth(clock(), timeZone), '00:00', timeZone);
  if (!restartsAt) throw new Error('no start of the next month');
  // The plan includes them; Settings says they cannot be connected here, so neither does this page offer them.
  const notSetUp: FeatureKey[] = [
    ...(getOutlook().available ? [] : (['intake.outlook'] as const)),
    // Calendar sync writes to a member's calendar through the Microsoft Teams connection.
    ...(getTeams().available ? [] : (['interviews.calendar'] as const)),
  ];
  return planUsageView(plan, { workspaceId: ctx.workspaceId, restartsAt, notSetUp });
}
