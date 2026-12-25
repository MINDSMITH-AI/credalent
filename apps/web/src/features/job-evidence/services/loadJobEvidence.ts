import 'server-only';
import { isSkillGap } from '@credalent/assessment';
import { log } from '@credalent/observability';
import { ForbiddenError, JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { cvView, readTally } from '@/features/evidence-profile/domain/cvStatus.ts';
import { columnOrder, requestLine, type JobEvidenceData } from '../domain/jobEvidence.ts';

/**
 * The job's evidence by competency (AIV-P1-105): assessment's `evidenceByCompetency` (the ranking's rows and order, a
 * strength word per competency) with the names from intake, the approved rubric's columns, and for admins and
 * recruiters each candidate's open evidence request. 'notFound' for a malformed id or a job the workspace does not have;
 * an interviewer, or a job-scoped member not granted the job, is refused by assessment and gets the 403 page
 * (`inActiveWorkspace`). Null with no workspace. The log line carries ids and counts, never a name or a strength.
 */
export async function loadJobEvidence(jobId: string): Promise<JobEvidenceData | 'notFound' | null> {
  // The layout runs alongside this page, so a malformed id must not reach the database from here either.
  if (!z.uuid().safeParse(jobId).success) return 'notFound';
  const result = await inActiveWorkspace(async (ctx): Promise<JobEvidenceData | 'notFound'> => {
    // Row-level security and the job scope hide the job; a job-scoped member falls through to assessment's refusal.
    const job = await getJobs().getJob(ctx, jobId);
    if (!job && !JOB_SCOPED_ROLES.includes(ctx.role)) return 'notFound';
    const matrix = await getAssessment().evidenceByCompetency(ctx, jobId);
    if (matrix.status === 'awaiting_rubric') return { status: 'awaitingRubric', jobId };
    // Read only after evidenceByCompetency authorised the job; columns from another version are never shown against it.
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    const columns =
      rubric?.id === matrix.rubricVersionId
        ? rubric.competencies
            .toSorted(columnOrder)
            .map((c) => ({ competencyId: c.id, name: c.name, needed: c.levelNeeded, weightPercent: c.weightPercent }))
        : [];
    const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
    const names = new Map(applicants.map((a) => [a.personId, a.displayName] as const));
    // Someone removed from the job (AIV-P1-465) is off its matrix, as off its ranking.
    const removed = new Set(applicants.filter((a) => a.stage === 'removed').map((a) => a.personId));
    // Requests are for those evidence lets read them (`evidence_request.view`); anyone else's page leaves the column out.
    const open = await getEvidence()
      .listOpenRequests(ctx, jobId)
      .catch((error: unknown) => {
        if (error instanceof ForbiddenError) return null;
        throw error;
      });
    const requests = open !== null;
    // The ranking's figures for the next step and the request wording (AIV-P1-278); the same authorisation as above.
    // shortcut: a second ranking read beside evidenceByCompetency's; carry backedScore and missingCritical on its rows
    // if the Evidence page's load time matters.
    const ranking = await getAssessment().listRanking(ctx, jobId);
    const figures = new Map(ranking.status === 'ranked' ? ranking.rows.map((r) => [r.candidateId, r] as const) : []);
    // The job's CVs as read (AIV-P1-468): someone removed is not one of them; read means an assessment result exists.
    const onJob = applicants.filter((a) => a.stage !== 'removed');
    const statuses = new Map(
      (await getEvidence().listCvStatuses(ctx, jobId, [...new Set(onJob.map((a) => a.personId))])).map(
        (s) => [s.candidateId, s] as const,
      ),
    );
    const askable = new Set(onJob.filter((a) => !a.archivedAt).map((a) => a.personId));
    const assessed = [...figures.values()].filter((f) => askable.has(f.candidateId));
    const gaps =
      assessed.length === 0
        ? 'unassessed'
        : assessed.some((f) => f.missingCritical.length > 0) ||
            (requests &&
              (await getAssessment().listSkillScores(ctx, jobId)).some(
                (s) => askable.has(s.candidateId) && s.rows.some((r) => r.mandatory && isSkillGap(r)),
              ))
          ? 'ask'
          : 'met';
    const read = readTally(
      onJob.map((a) => {
        const status = statuses.get(a.personId);
        return {
          read: figures.has(a.personId),
          cv: status && cvView({ ...status, cvReceived: a.cvReceived }, { jobId, rubricApproved: true }, false).state,
        };
      }),
    );
    return {
      status: 'ready',
      jobId,
      jobTitle: job?.title ?? null,
      columns,
      requests,
      gaps,
      read,
      rows: matrix.rows
        .filter((row) => !removed.has(row.candidateId))
        .map((row) => ({
          personId: row.candidateId,
          name: names.get(row.candidateId) ?? null,
          cells: Object.fromEntries(row.cells.map((c) => [c.competencyId, c.strength])),
          nothingBacked: figures.get(row.candidateId)?.backedScore === 0,
          // Something backed too: a rubric with no mandatory competency leaves `missingCritical` empty for anyone.
          needsMet:
            (figures.get(row.candidateId)?.backedScore ?? 0) > 0 &&
            figures.get(row.candidateId)?.missingCritical.length === 0,
          ...(open && { request: requestLine(open, row.candidateId) }),
        })),
    };
  });
  if (!result) return null;
  if (result.value !== 'notFound')
    log.info(
      {
        area: 'job-evidence',
        jobId,
        'credalent.assessment.ranked': result.value.status === 'ready' ? result.value.rows.length : 0,
      },
      'evidence by competency listed',
    );
  return result.value;
}
