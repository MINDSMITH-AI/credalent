import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { JobRanking } from '@credalent/assessment';
import type { InsightsContract, RoleEvidence } from '@credalent/insights';
import { createInsights } from '@credalent/insights/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { evidenceFound } from '@/features/job-header/domain/jobHeader.ts';
import { assessedRankings } from './assessed';
import { getAssessment } from './assessment';
import { getDb } from './db';
import { getIntake } from './intake';
import { getApprovedRubricReads, getJobs } from './jobs';
import { getWorkspaces } from './workspace';

/**
 * Every open job with an approved rubric, its competencies and its ranking's strength words (AIV-P2-026), for thin
 * evidence, and its "People with evidence" counted as the Jobs list counts it (`evidenceFound` over `listRanking`, AIV-P1-326).
 * Jobs and assessment authorise their own reads in the member's transaction; the rubric is read only after
 * `evidenceByCompetency` authorised the job, and only when it is the version the ranking is on.
 */
export async function rolesEvidence(ctx: WorkspaceContext): Promise<RoleEvidence[]> {
  const jobs = (await getJobs().listJobsForDesk(ctx)).filter((job) => job.stage !== 'closed' && job.rubric.approved);
  const roles: Omit<RoleEvidence, 'found'>[] = [];
  const rankings: Record<string, JobRanking> = {};
  // One after another: the reads share the request's transaction.
  // shortcut: three reads per approved job; batch them when a workspace runs more than a few dozen open jobs.
  for (const job of jobs) {
    const matrix = await getAssessment().evidenceByCompetency(ctx, job.id);
    if (matrix.status !== 'ranked') continue;
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, job.id);
    if (rubric?.id !== matrix.rubricVersionId) continue;
    rankings[job.id] = await getAssessment().listRanking(ctx, job.id);
    roles.push({
      jobId: job.id,
      jobTitle: job.title,
      competencies: rubric.competencies.map((c) => ({ id: c.id, name: c.name, weightPercent: c.weightPercent })),
      ranked: matrix.rows,
    });
  }
  // As the Jobs list: an empty result on an unreadable CV is not assessed (AIV-P1-776).
  const assessed = await assessedRankings(ctx, rankings);
  // Without anyone removed or withdrawn, as the job's own page counts (AIV-P1-782).
  const people = await getIntake().peopleOnJobs(
    ctx,
    roles.map((role) => role.jobId),
  );
  return roles.map((role) => {
    const counted = (assessed.get(role.jobId) ?? []).filter((r) => people.get(role.jobId)?.has(r.candidateId));
    const ids = new Set(counted.map((r) => r.candidateId));
    // One set of people under every figure of the job: "1 of 7" and the thin list's "of 7" (AIV-P1-799).
    return { ...role, ranked: role.ranked.filter((r) => ids.has(r.candidateId)), found: evidenceFound(counted) };
  });
}

let insights: InsightsContract | undefined;
/** The app's one insights module instance (AIV-P2-025); every call takes the request context from `inActiveWorkspace`. */
export const getInsights = (): InsightsContract =>
  (insights ??= createInsights(getWorkspaces(), createAudit(getDb()), rolesEvidence));
