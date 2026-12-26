import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getTeams } from '@/server/teams';
import type { TeamsView } from '../domain/teams.ts';

/** The member's own Microsoft Teams (AIV-P1-198), or null for a role that schedules no interview. */
export async function loadTeams(ctx: WorkspaceContext): Promise<Omit<TeamsView, 'outcome'> | null> {
  if (ctx.role !== 'admin' && ctx.role !== 'recruiter') return null;
  const { available } = getTeams();
  return { available, connection: await getTeams().getTeamsConnection(ctx) };
}
