import 'server-only';
import { log } from '@credalent/observability';
import { ForbiddenError, JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { z } from 'zod';
import { assessedRankings } from '@/server/assessed';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { listedCount, onJobRanking } from '@/features/ranking/domain/ranking.ts';
import { calibrateData, type CalibrateData } from '../domain/calibrate.ts';

const userName = async (userId: string) => {
  const user = await getIdentity().getUser(userId);
  return user ? (user.displayName ?? user.email) : '';
};

/**
 * The Calibrate page's data (AIV-P2-071): assessment's summary with the names from intake and the members from identity.
 * Opening the page starts the job's calibration (the six are fixed once, `startCalibration` returns the one already
 * started), for the members who record (`calibration.record`); an interviewer or a job not granted gets the 403 page
 * (`inActiveWorkspace`), and 'notFound' is a malformed id or a job the workspace does not have. Null with no workspace.
 * The log line carries ids and counts, never a name or a reason.
 * shortcut: the start is a write on a page read, idempotent and unaudited; give it a "Start calibration" button if the
 * start ever needs a person's word.
 */
export async function loadCalibrate(jobId: string): Promise<CalibrateData | 'notFound' | null> {
  // The layout runs alongside this page, so a malformed id must not reach the database from here either.
  if (!z.uuid().safeParse(jobId).success) return 'notFound';
  const result = await inActiveWorkspace(async (ctx) => {
    const job = await getJobs().getJob(ctx, jobId);
    if (!job && !JOB_SCOPED_ROLES.includes(ctx.role)) return 'notFound' as const;
    const summary = await getAssessment().startCalibration(ctx, jobId);
    if (summary.status !== 'started')
      return calibrateData(jobId, summary, { userId: ctx.userId, name: '' }, new Map(), new Map(), () => undefined);
    // Read only after assessment authorised the job; names from another version are never shown against its ranking.
    const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    // "Rubric version" (AIV-P1-513): the job's own read, scoped to the member like `getJob`.
    const approved = await getJobs().getApprovedRubric(ctx, jobId);
    const competencies = new Map(
      rubric?.id === summary.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
    );
    const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
    const names = new Map(applicants.map((a) => [a.personId, a.displayName] as const));
    // Not assessed = listed with no row in the ranking; not yet scored = a row with no evidence (as the ranking page counts).
    const ranking = await getAssessment().listRanking(ctx, jobId);
    // An empty result on an unreadable CV is not assessed (AIV-P1-776).
    const assessed = (await assessedRankings(ctx, { [jobId]: ranking })).get(jobId) ?? [];
    const rows = onJobRanking(assessed, applicants);
    const notAssessed = listedCount(applicants) - rows.length;
    const notScored = rows.filter((r) => r.notYetScored).length;
    // "Propose" and "Keep" are for whoever may change the scoring guide; assessment checks it again (AIV-P2-072).
    const canPropose =
      !!job &&
      (await getWorkspaces()
        .authorize(ctx, 'rubric.edit', { jobId: job.id, clientId: job.clientId })
        .then(
          () => true,
          (error: unknown) => {
            if (error instanceof ForbiddenError) return false;
            throw error;
          },
        ));
    // shortcut: one identity read per person who recorded, as the members screen does; batch it with identity.
    const members = new Map(
      await Promise.all(summary.people.map(async (p) => [p.userId, await userName(p.userId)] as const)),
    );
    return calibrateData(
      jobId,
      summary,
      { userId: ctx.userId, name: members.get(ctx.userId) ?? (await userName(ctx.userId)) },
      names,
      members,
      (id) => competencies.get(id),
      canPropose,
      approved?.id === summary.rubricVersionId ? { version: approved.version, approvedAt: approved.approvedAt } : null,
      notAssessed,
      notScored,
    );
  });
  if (!result) return null;
  if (result.value !== 'notFound')
    log.info(
      {
        area: 'calibrate',
        jobId,
        'credalent.calibrate.cards': result.value.status === 'ready' ? result.value.cards.length : 0,
      },
      'calibration listed',
    );
  return result.value;
}
