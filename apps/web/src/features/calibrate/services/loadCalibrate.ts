import 'server-only';
import { log } from '@credalent/observability';
import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { z } from 'zod';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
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
    const competencies = new Map(
      rubric?.id === summary.rubricVersionId ? rubric.competencies.map((c) => [c.id, c.name] as const) : [],
    );
    const names = new Map(
      (await getIntake().listApplicationsForJob(ctx, jobId)).map((a) => [a.personId, a.displayName] as const),
    );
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
