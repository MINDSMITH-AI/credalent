import type { Tx } from '@credalent/db/client';
import { eq } from 'drizzle-orm';
import type { ReleaseEffects } from '../contracts/index.ts';
import { overrideCounts, releaseMoves, type RunChange, type RunFact } from '../domain/releaseMoves.ts';
import { interviewChange, result } from './schema.ts';

/**
 * What each release moved and how often a person corrected each prompt version in one workspace (AIV-P2-252), from the
 * mapping runs handed in and the stored results. Counts only leave here: no person, job or score (ADR-012 point 7).
 * An erased person has no result and no run left, so they are no longer counted. The `workspace_id` filter, then
 * row-level security on the transaction's workspace (ADR-005).
 * shortcut: reads every result of the workspace; bound it by time when a workspace holds more than a few thousand.
 */
export async function releaseEffects(
  tx: Tx,
  workspaceId: string,
  facts: { runs: readonly RunFact[]; changes: readonly RunChange[] },
): Promise<Awaited<ReturnType<ReleaseEffects['effectsFor']>>> {
  const scores = await tx
    .select({
      candidateId: result.candidateId,
      jobId: result.jobId,
      rubricVersionId: result.rubricVersionId,
      policyVersion: result.policyVersion,
      backedScore: result.backedScore,
      assessedAt: result.assessedAt,
    })
    .from(result)
    .where(eq(result.workspaceId, workspaceId));
  const interviews = await tx
    .select({ candidateId: interviewChange.candidateId, jobId: interviewChange.jobId, at: interviewChange.appliedAt })
    .from(interviewChange)
    .where(eq(interviewChange.workspaceId, workspaceId));
  return {
    releases: releaseMoves(facts.runs, facts.changes, scores, interviews),
    overrides: overrideCounts(facts.runs, facts.changes, interviews),
  };
}
