import 'server-only';
import { recruits, WorkspaceError, type Group, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { featureLock } from '@/server/features';
import { getJobs } from '@/server/jobs';

// What adding someone to the team asks outside the workspaces module, shared by its server actions.

/** Only the workspace's own jobs may be named: the workspaces module does not know the jobs module's ids. */
export const assertOwnJobs = async (ctx: WorkspaceContext, jobIds: string[]) => {
  const known = new Set((await getJobs().listJobs(ctx)).map((j) => j.id));
  // A job that is not the workspace's is treated as no job chosen: the form only offers the workspace's own.
  if (!jobIds.every((id) => known.has(id))) throw new WorkspaceError('jobs_required');
};

/**
 * SAFETY: the members limit, claimed only for a role that uses a place (the owner, admins and recruiters, ADR-029 point
 * 12, AIV-P2-207): hiring owners and interviewers are free, so they are invited at the limit too.
 */
export const placeLock = async (ctx: WorkspaceContext, role: Role) =>
  recruits(role) ? featureLock(ctx, 'core.members') : null;

/** Whether one of these groups holds the job, itself or through its client (ADR-029 point 11). */
export const groupCovers = (groups: readonly Group[], job: { id: string; clientId: string | null }) =>
  groups.some((g) => g.jobIds.includes(job.id) || (job.clientId !== null && g.clientIds.includes(job.clientId)));
