import 'server-only';
import { defaultLocale, formatDate } from '@credalent/i18n';
import { personLabel } from '@credalent/identity';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { getJobs, getLibrary } from '@/server/jobs';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';

type Option = { value: string; label: string };
type NewJobOptions = {
  /** Active members with role Hiring owner, by name. */
  hiringOwners: Option[];
  /** An agency's clients that are not archived; null for an in-house team, which names a team instead. */
  clients: Option[] | null;
  synthetic: boolean;
  /** The workspace's hiring focus, which preselects the job type when the catalogue offers it. */
  hiringFocus: string;
};

/**
 * What the add-job form may offer, for an admin or recruiter only (`job.create`; anyone else is refused with
 * `ForbiddenError`). The server action reads it again, so a posted hiring owner or client must be one of these.
 */
export async function newJobOptions(ctx: WorkspaceContext): Promise<NewJobOptions> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'job.create');
  const workspace = await workspaces.getWorkspace(ctx);
  if (!workspace) throw new Error('active workspace not found');
  const owners = (await workspaces.listMembers(ctx)).filter((m) => m.role === 'hiring_owner' && m.status === 'active');
  // shortcut: one identity read per hiring owner; a batch read in identity when a workspace has more than a handful.
  const hiringOwners = (
    await Promise.all(
      owners.map(async ({ userId }) => {
        const user = await getIdentity().getUser(userId, ctx);
        return user && { value: userId, label: personLabel(user) };
      }),
    )
  ).filter((o) => o !== null);
  const clients =
    workspace.type === 'agency'
      ? (await workspaces.listClients(ctx))
          // A recruiter in a group adds jobs for their groups' clients only (ADR-029 point 11), not for one they list
          // because an admin gave them a single job of it.
          .filter((c) => !c.archivedAt && (!ctx.reach || ctx.reach.clientIds.includes(c.id)))
          .map((c) => ({ value: c.id, label: c.name }))
      : null;
  return {
    hiringOwners: hiringOwners.toSorted((a, b) => a.label.localeCompare(b.label)),
    clients,
    synthetic: workspace.synthetic,
    hiringFocus: workspace.hiringFocus,
  };
}

/**
 * The role templates "Start from a template" offers (AIV-P1-559), by name; admins and recruiters only, as `newJobOptions`
 * (the jobs module authorises `library.read`).
 */
export async function templateOptions(ctx: WorkspaceContext): Promise<(Option & { title: string })[]> {
  return (await getLibrary().listTemplates(ctx)).map(({ id, name }) => ({ value: id, label: name, title: name }));
}

/**
 * The jobs "Copy competencies from an earlier job" offers (AIV-P1-165): each job of the workspace that has a rubric,
 * newest first, told apart by its client (an agency) or team and the day it was added, in the workspace's time zone:
 * "QA Automation Engineer · Payments platform · 3 December 2026" (AIV-P1-482). Admins and recruiters only, as
 * `newJobOptions`.
 */
export async function earlierJobOptions(ctx: WorkspaceContext): Promise<(Option & { title: string })[]> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'job.create');
  const jobs = (await getJobs().listJobsForDesk(ctx)).filter((job) => job.rubric.latest);
  if (jobs.length === 0) return [];
  // Archived clients too: an earlier job keeps its client's name.
  const [clientList, timeZone] = await Promise.all([workspaces.listClients(ctx), workspaceTimeZone(ctx)]);
  const clients = new Map(clientList.map((c) => [c.id, c.name]));
  return jobs
    .map((job) => ({
      value: job.id,
      title: job.title,
      label: [
        job.title,
        job.clientId ? clients.get(job.clientId) : job.team,
        formatDate(job.createdAt, defaultLocale, timeZone),
      ]
        .filter(Boolean)
        .join(' · '),
    }))
    .toReversed();
}
