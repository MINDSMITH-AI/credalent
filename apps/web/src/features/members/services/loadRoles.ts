import 'server-only';
import {
  ForbiddenError,
  invitationState,
  JOB_SCOPED_ROLES,
  onTeam,
  PERMISSIONS,
  recruits,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { clock } from '@/server/clock';
import { getWorkspaces } from '@/server/workspace';
import { personLabel } from '@credalent/identity';
import { getIdentity } from '@/server/auth';
import {
  roleTable,
  TEAM_ROLES,
  type HandOverCard,
  type OwnerChangeNotice,
  type RoleCard,
  type RoleTableRow,
} from '../domain/members.ts';
import { loadHandOver } from './loadHandOver.ts';

export type RolesData = {
  cards: RoleCard[];
  table: RoleTableRow[];
  /** Whether the viewer may open the team list and add people (`member.invite`): the People tab and "Add people". */
  manages: boolean;
  /** Whether the viewer leads a group (AIV-P2-216): the Groups tab. */
  leads: boolean;
  /** "Hand over the workspace", for the owner and admins; null for a recruiter, and while there is no owner. */
  handOver: HandOverCard | null;
  /**
   * For the owner alone (AIV-P2-205): the change of owner that Credalent's operators agreed to and that names them, or
   * null when none waits; undefined for everyone else, who is told nothing of it.
   */
  ownerChange?: OwnerChangeNotice | null;
};

/** The change that would replace the caller as owner, with the chosen admin's name; the module gives it to nobody else. */
async function loadOwnerChange(ctx: WorkspaceContext): Promise<OwnerChangeNotice | null> {
  const change = await getWorkspaces().getOwnerChange(ctx);
  if (!change) return null;
  const to = await getIdentity().getUser(change.toUserId, ctx);
  return { to: to ? personLabel(to) : null, applyAt: change.applyAt.toISOString() };
}

/**
 * "What each role can do" (AIV-P2-208), for the owner, admins and recruiters (`team.roles`; anyone else gets
 * `ForbiddenError`, the 403 page): how many people hold each role, and the table computed here from the permission map
 * the server checks. Counts only, no name or email. The invitations and the hand-over card are the owner's and admins'.
 */
export async function loadRoles(ctx: WorkspaceContext): Promise<RolesData> {
  const workspaces = getWorkspaces();
  await workspaces.authorize(ctx, 'team.roles');
  const manages = await workspaces.authorize(ctx, 'member.invite').then(
    () => true,
    (error: unknown) => {
      if (error instanceof ForbiddenError) return false;
      throw error;
    },
  );
  const members = (await workspaces.listMembers(ctx)).filter(onTeam);
  const now = clock();
  const open = manages
    ? (await workspaces.listInvitations(ctx)).filter((i) => invitationState(i, now) === 'open')
    : null;
  return {
    cards: TEAM_ROLES.map((role) => ({
      role,
      people: members.filter((m) => m.role === role).length,
      invited: open && open.filter((i) => i.role === role).length,
      usesPlace: recruits(role),
    })),
    table: roleTable(PERMISSIONS, JOB_SCOPED_ROLES),
    manages,
    leads: (await workspaces.ledGroups(ctx)).length > 0,
    handOver: manages ? await loadHandOver(ctx) : null,
    ...(ctx.role === 'owner' && { ownerChange: await loadOwnerChange(ctx) }),
  };
}
