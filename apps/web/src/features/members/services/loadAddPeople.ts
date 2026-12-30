import 'server-only';
import { defaultLocale, getTranslations, zoneLabel } from '@credalent/i18n';
import { isAdmin, onTeam, type WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { featureState } from '@/server/features';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import type { GroupChoice } from '../domain/addPeople.ts';
import type { Option, Places } from '../domain/members.ts';

export type AddPeopleData = {
  /** The workspace's jobs that are not closed, for the job picker; two of one title say what tells them apart. */
  jobs: Option[];
  /** An agency's clients that are not archived; null for an in-house team. */
  clients: Option[] | null;
  /** How long an invitation's link works (the workspace's `invitationDays`). */
  days: number;
  /** Places used and the plan's limit; null where nothing is limited (the pilot). */
  places: Places | null;
  /** The groups to add people to (AIV-P2-216): all for an admin, a leader's own for a leader. */
  groups: GroupChoice[];
  /** The viewer is a group's leader, not an admin. */
  leads: boolean;
  /**
   * The addresses of the people on the team, so the form can name one before sending; the action checks again. Empty for
   * a leader, who is not given the company's addresses.
   */
  onTeam: string[];
};

/**
 * The team's addresses, paused members' too (AIV-P2-212), lower-case. The workspaces module holds user ids only, so the addresses are read from
 * identity, in the context's transaction (a second pooled connection while it is held can exhaust the pool). The caller
 * authorises adding people first.
 */
export async function teamEmails(ctx: WorkspaceContext): Promise<string[]> {
  const members = (await getWorkspaces().listMembers(ctx)).filter(onTeam);
  const users = await getIdentity().getUsers(
    members.map((m) => m.userId),
    ctx,
  );
  return [...users.values()].map((user) => user.email.trim().toLowerCase());
}

const clientOption = (c: { id: string; name: string }) => ({ value: c.id, label: c.name });

/**
 * "Add people" (AIV-P2-209), for the owner and admins (`member.invite`) and a group's leader (AIV-P2-216, `listGroups`);
 * anyone else gets `ForbiddenError`, the 403 page.
 */
export async function loadAddPeople(ctx: WorkspaceContext): Promise<AddPeopleData> {
  const workspaces = getWorkspaces();
  const leads = !isAdmin(ctx.role);
  if (!leads) await workspaces.authorize(ctx, 'member.invite');
  const groups = await workspaces.listGroups(ctx);
  const workspace = await workspaces.getWorkspace(ctx);
  if (!workspace) throw new Error('active workspace not found');
  const jobs = (await getJobs().listJobs(ctx)).filter((j) => j.stage !== 'closed');
  const clients = workspace.type === 'agency' ? (await workspaces.listClients(ctx)).filter((c) => !c.archivedAt) : null;
  const seats = await featureState(ctx, 'core.members');
  const timeZone = await workspaceTimeZone(ctx);
  const t = await getTranslations(defaultLocale, timeZone);
  const zone = zoneLabel(timeZone);
  const jobOption = (j: (typeof jobs)[number]) => {
    const title = j.title.toLowerCase();
    if (!jobs.some((other) => other.id !== j.id && other.title.toLowerCase() === title))
      return { value: j.id, label: j.title };
    const added = t('members.picker.added', { added: j.createdAt, zone });
    const detail = [clients?.find((c) => c.id === j.clientId)?.name, j.location, added].filter(Boolean).join(' · ');
    return { value: j.id, label: t('members.picker.sameTitle', { title: j.title, detail }) };
  };
  return {
    jobs: jobs.map(jobOption),
    clients: clients?.map(clientOption) ?? null,
    groups: groups.map((group) => {
      const held = jobs.filter(
        (j) => group.jobIds.includes(j.id) || (j.clientId !== null && group.clientIds.includes(j.clientId)),
      );
      return {
        value: group.id,
        label: group.name,
        openJobs: held.length,
        // A leader gives nobody a job they may only look at: the server refuses it.
        jobs: held.filter((j) => !ctx.reach?.lookJobIds.includes(j.id)).map(jobOption),
        clients: clients?.filter((c) => group.clientIds.includes(c.id)).map(clientOption) ?? null,
      };
    }),
    leads,
    days: (await workspaces.getSettings(ctx)).invitationDays,
    places:
      typeof seats.used === 'number' && typeof seats.limit === 'number'
        ? { used: seats.used, limit: seats.limit }
        : null,
    onTeam: leads ? [] : await teamEmails(ctx),
  };
}
