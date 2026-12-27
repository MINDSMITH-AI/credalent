import 'server-only';
import { IntakeError } from '@credalent/intake';
import { ForbiddenError, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { getIntake } from './intake';
import { getJobs } from './jobs';

// What a server action on candidate data names to the policy for a recruiter in a group (ADR-029 point 11, AIV-P2-219):
// `workspaceAction`'s `resource`. Each use case checks the stored record again.

/**
 * The job a server action that adds to `jobId` names to the policy (ADR-029 point 11): a recruiter in a group must
 * work on it, and one they cannot see reads as not found. For anyone else `candidate.create` stays workspace-wide, as
 * it was: no job is named, and none is read here.
 */
export async function jobAddedTo(
  ctx: WorkspaceContext,
  { jobId }: { jobId: string },
): Promise<JobResource | undefined> {
  if (!ctx.reach) return undefined;
  const job = await getJobs().getJob(ctx, jobId);
  if (!job) throw new IntakeError('job_not_found');
  return { jobId: job.id, clientId: job.clientId };
}

/**
 * The job a server action on these people names to the policy (ADR-029 point 11): for a recruiter in a group, a job
 * of theirs one of the people is on, one they work on before one they only look at, and 403 when there is none. The
 * candidates module then checks every person. For anyone else the action stays workspace-wide, as it was: no job is
 * named, and nothing is read here.
 */
export async function jobOfPeople(
  ctx: WorkspaceContext,
  personIds: readonly string[],
): Promise<JobResource | undefined> {
  if (!ctx.reach) return undefined;
  const { lookJobIds } = ctx.reach;
  const jobIds = (await getIntake().listApplicationsOfPeople(ctx, [...personIds])).map((a) => a.jobId);
  const jobId = jobIds.find((id) => !lookJobIds.includes(id)) ?? jobIds[0];
  const job = jobId ? await getJobs().getJob(ctx, jobId) : null;
  if (!job) throw new ForbiddenError();
  return { jobId: job.id, clientId: job.clientId };
}

/**
 * The job a server action on `jobId`'s candidates names to the policy: as `jobAddedTo`, but a job a recruiter in a
 * group cannot see is 403, for an action with no "not found" answer of its own.
 */
export async function jobWorkedOn(
  ctx: WorkspaceContext,
  { jobId }: { jobId: string },
): Promise<JobResource | undefined> {
  if (!ctx.reach) return undefined;
  const job = await getJobs().getJob(ctx, jobId);
  if (!job) throw new ForbiddenError();
  return { jobId: job.id, clientId: job.clientId };
}
