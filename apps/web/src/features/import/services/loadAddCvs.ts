import 'server-only';
import { assessedResults } from '@/features/evidence-profile/domain/cvStatus.ts';
import { countProgress } from '@/features/mcp/domain/progress.ts';
import { liveRows, onJobRanking, toCandidateRows } from '@/features/ranking/domain/ranking.ts';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads } from '@/server/jobs';
import { getCandidates } from '@/server/people';
import { inActiveWorkspace } from '@/server/workspace';
import { addCvsView, batchSummary, heldReading, withoutCv, type AddCvsView } from '../domain/addCvs.ts';

/**
 * Where the job's CVs stand (AIV-P1-267): the job progress counts as get_job_progress counts them (AIV-P1-246) and the
 * ranking's rows. Intake, evidence and assessment each check the member's role and job scope; the page reaches here
 * only for admins and recruiters. Null with no workspace.
 */
export async function loadAddCvs(jobId: string): Promise<AddCvsView | null> {
  const result = await inActiveWorkspace(async (ctx) => {
    const everyone = await getIntake().listApplicationsForJob(ctx, jobId);
    // Someone removed or withdrawn is in none of this page's counts (AIV-P1-782).
    const applicants = liveRows(everyone);
    const ranking = await getAssessment().listRanking(ctx, jobId);
    const personIds = [...new Set(applicants.map((a) => a.personId))];
    const statuses = await getEvidence().listCvStatuses(ctx, jobId, personIds);
    // Read only after listRanking authorised the job, as the ranking page does: "Read against the 11 skills".
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    // The results page's duplicate rule over the newest add's people: workspace-wide, never another workspace's.
    // detectDuplicates is admins' and recruiters' only: the page lets no other role this far (its forbidden() guard).
    const latest = await getIntake().latestBatch(ctx, jobId);
    const batch = latest && batchSummary(latest, await getCandidates().detectDuplicates(ctx, latest.personIds));
    return { everyone, applicants, ranking, personIds, statuses, skills: rubric?.competencies.length ?? null, batch };
  });
  if (!result) return null;
  const { everyone, applicants, ranking, personIds, statuses, skills, batch } = result.value;
  const ranked = ranking.status === 'ranked' ? onJobRanking(ranking.rows, everyone) : [];
  // Competency names are not shown here, so none is looked up. An empty result on an unreadable CV is not assessed
  // (AIV-P1-776): it needs a look, and is in no suggestion bucket.
  const rows = toCandidateRows(applicants, assessedResults(ranked, statuses), () => undefined);
  const view = addCvsView(
    rows,
    applicants.map((a) => a.receivedAt),
    {
      // Evidence reads still running do not hold the page back: get_job_progress reports them, this page does not.
      ...countProgress(
        personIds.length,
        statuses,
        ranked,
        0,
        new Set(applicants.filter((a) => a.held).map((a) => a.personId)),
      ),
      // Held people are already out of "still assessing", so they are never taken out of it twice.
      withoutCv: withoutCv(
        applicants.filter((a) => !a.held),
        statuses,
        new Set(ranked.map((r) => r.candidateId)),
        new Date(),
      ),
      heldReading: heldReading(applicants, statuses, new Date()),
    },
    { awaitingRubric: ranking.status === 'awaiting_rubric', skills },
  );
  return { ...view, batch };
}
