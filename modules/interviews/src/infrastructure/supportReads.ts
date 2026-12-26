import type { Tx } from '@credalent/db/client';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { BUILT_IN_PLAN } from '../domain/roundPlan.ts';
import { roundPlans, teamsConnections } from './schema.ts';

// For support while the workspace's admin allows it (AIV-P5-083, ADR-030 point 3): setup only, never an interview.

/** The workspace's default rounds: names and formats, not the competencies each tests (scoring guide content). */
export async function supportRoundsAsSystem(tx: Tx, workspaceId: string) {
  const [found] = await tx
    .select({ rounds: roundPlans.rounds })
    .from(roundPlans)
    .where(and(eq(roundPlans.workspaceId, workspaceId), isNull(roundPlans.jobId)));
  return (found?.rounds ?? BUILT_IN_PLAN).map(({ name, format }, index) => ({ number: index + 1, name, format }));
}

/** Who connected Microsoft Teams, and when; never a token or the organisation's ids. */
export const supportTeamsAsSystem = (tx: Tx, workspaceId: string) =>
  tx
    .select({
      userId: teamsConnections.userId,
      organisation: teamsConnections.organisation,
      connectedAt: teamsConnections.connectedAt,
    })
    .from(teamsConnections)
    .where(eq(teamsConnections.workspaceId, workspaceId))
    .orderBy(asc(teamsConnections.connectedAt));
