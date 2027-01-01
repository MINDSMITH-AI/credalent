import 'server-only';
import { isSkillGap } from '@credalent/assessment';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { log } from '@credalent/observability';
import { ForbiddenError, JOB_SCOPED_ROLES, recruits } from '@credalent/workspaces';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { cvTitles } from '@/server/cvTitles';
import { arrivedTooLongAgo } from '@/server/arrivals';
import { getDecisions } from '@/server/decisions';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { liveRows, offJob } from '@/features/ranking/domain/ranking.ts';
import { cvView, gaveNothing, readTally } from '@/features/evidence-profile/domain/cvStatus.ts';
import { columnOrder, requestLine, type JobEvidenceData, type WaitingCv } from '../domain/jobEvidence.ts';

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
    const rubricApproved = matrix.status !== 'awaiting_rubric';
    const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
    // The job's CVs as read (AIV-P1-468): someone removed or withdrawn is not one of them; read means an assessment result exists.
    const onJob = liveRows(applicants);
    const statuses = new Map(
      (await getEvidence().listCvStatuses(ctx, jobId, [...new Set(onJob.map((a) => a.personId))])).map(
        (s) => [s.candidateId, s] as const,
      ),
    );
    // Decided here from the member's role, not in the browser; the retry checks it again (AGENTS.md 1.3).
    const mayRetry = recruits(ctx.role) && job?.stage !== 'closed';
    const people = onJob.map(({ personId, displayName, cvReceived, receivedAt, held }) => {
      const status = statuses.get(personId);
      const arrivalStuck = arrivedTooLongAgo(receivedAt);
      return {
        personId,
        displayName,
        status,
        cv:
          status &&
          cvView(
            { ...status, cvReceived, arrivalStuck, unnamed: displayName === UNNAMED_APPLICANT, held },
            { jobId, rubricApproved },
            mayRetry,
          ),
      };
    });
    // Someone with a result is on the matrix, however their newest CV stands; everyone else on the job is listed beside
    // it with where they stand, so the two hold every person once (AIV-P1-799).
    const waitingBeside = async (assessed: ReadonlySet<string>): Promise<WaitingCv[]> => {
      const waiting = people.flatMap(({ cv, ...p }) => (cv && !assessed.has(p.personId) ? [{ ...p, cv }] : []));
      const titles = await cvTitles(
        ctx,
        waiting.map((p) => ({ ...p, key: p.personId, fileId: p.status?.cv?.fileId, jobTitle: job?.title ?? '' })),
      );
      return waiting.map(({ personId, displayName, cv }) => {
        const title = titles.get(personId);
        return { personId, name: displayName, ...(title && { title }), cv };
      });
    };
    if (matrix.status === 'awaiting_rubric')
      return { status: 'awaitingRubric', jobId, waiting: await waitingBeside(new Set()) };
    // Read only after evidenceByCompetency authorised the job; columns from another version are never shown against it.
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    const columns =
      rubric?.id === matrix.rubricVersionId
        ? rubric.competencies
            .toSorted(columnOrder)
            .map((c) => ({ competencyId: c.id, name: c.name, needed: c.levelNeeded, weightPercent: c.weightPercent }))
        : [];
    const names = new Map(applicants.map((a) => [a.personId, a.displayName] as const));
    // Someone removed from the job (AIV-P1-465) is off its matrix, as off its ranking.
    const removed = new Set(applicants.filter((a) => offJob(a.stage)).map((a) => a.personId));
    // Requests are for those evidence lets read them (`evidence_request.view`); anyone else's page leaves the column out.
    const open = await getEvidence()
      .listOpenRequests(ctx, jobId)
      .catch((error: unknown) => {
        if (error instanceof ForbiddenError) return null;
        throw error;
      });
    const requests = open !== null;
    const hired = (await getDecisions().listHiresForJobs(ctx, [jobId])).get(jobId.toLowerCase());
    // The ranking's figures for the next step and the request wording (AIV-P1-278); the same authorisation as above.
    // shortcut: a second ranking read beside evidenceByCompetency's; carry backedScore and missingCritical on its rows
    // if the Evidence page's load time matters.
    const ranking = await getAssessment().listRanking(ctx, jobId);
    const figures = new Map(ranking.status === 'ranked' ? ranking.rows.map((r) => [r.candidateId, r] as const) : []);
    const askable = new Set(onJob.filter((a) => !a.archivedAt && a.personId !== hired).map((a) => a.personId));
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
    // A score stands however the newest CV reads, so only the unscored can be "could not be read" (AIV-P1-776).
    const read = readTally(
      people.map((p) => {
        const figure = figures.get(p.personId);
        // The one rule for "assessed" (`assessedResults`).
        const counted = figure && (!figure.notYetScored || !p.status || !gaveNothing(p.status));
        return { read: !!counted, cv: figure && !figure.notYetScored ? null : p.cv?.state };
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
      waiting: await waitingBeside(new Set(figures.keys())),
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
          ...(row.candidateId === hired && { hired: true as const }),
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
