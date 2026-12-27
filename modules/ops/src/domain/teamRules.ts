// Who may act on whom in the operator team (AIV-P2-202, AIV-P2-203; ADR-029 points 2, 6 and 8). The only copy of these
// rules: every team use case asks `teamRule` before it writes. Pure: no I/O. The two-owner count needs the locked Owner
// rows, so it stays with them in application/operators.ts.
import { needsSecondPerson, operatorMay, type OperatorRole } from './permissions.ts';

export const TEAM_ACTIONS = [
  'invite',
  'resend',
  'take_back',
  'change_role',
  'pause',
  'resume',
  'set_last_day',
  'remove',
  'sign_out',
] as const;
export type TeamAction = (typeof TEAM_ACTIONS)[number];

/** Who acts: their identity user id and the role they hold now. */
export type TeamActor = { userId: string; role: OperatorRole };

/**
 * Who is acted on: the role they hold (an invitation: the role it gives), their user id once they have signed in, and
 * whether PLATFORM_OPERATOR_EMAILS names them.
 */
export type TeamTarget = { userId: string | null; role: OperatorRole; configured: boolean };

export const TEAM_REFUSALS = ['role_refused', 'configured_owner', 'self', 'owner_only', 'owner_no_last_day'] as const;
export type TeamRefusal = (typeof TEAM_REFUSALS)[number];

/** Refused, or allowed under the permission the action needs, alone or only when a second person agrees. */
export type TeamRuling = { refused: TeamRefusal } | { permission: 'team.manage' | 'team.owner'; secondPerson: boolean };

/** An Owner named in configuration, or the row such an Owner got at sign-in: never changed from the console. */
export const isConfiguredOwner = (
  row: { email: string; fromConfig: boolean },
  configured: ReadonlySet<string>,
): boolean => configured.has(row.email) || row.fromConfig;

// What takes access away or changes it: never done to a configured Owner, and never to oneself.
const CHANGES_ACCESS: readonly TeamAction[] = ['change_role', 'pause', 'resume', 'set_last_day', 'remove'];

/**
 * The one answer to "may this person do this to that person?". In order: only roles that manage the team act at all; a
 * configured Owner is not changed here; nobody changes their own role, pauses or removes themselves; only an Owner acts
 * on an Owner or makes one (an Admin never invites, changes, pauses, removes or signs out an Owner); an Owner has no
 * last day. Making an Owner (an invitation, a role change to Owner) or removing one (a role change from Owner, a
 * removal) needs `team.owner`, so a second person; everything else needs `team.manage`.
 */
export function teamRule(
  actor: TeamActor,
  action: TeamAction,
  target: TeamTarget,
  to: { role?: OperatorRole; lastDay?: string | null } = {},
): TeamRuling {
  if (!operatorMay(actor.role, 'team.manage')) return { refused: 'role_refused' };
  const changesAccess = CHANGES_ACCESS.includes(action);
  if (changesAccess && target.configured) return { refused: 'configured_owner' };
  if (changesAccess && target.userId !== null && target.userId === actor.userId) return { refused: 'self' };
  const owner = target.role === 'owner' || to.role === 'owner';
  if (owner && !operatorMay(actor.role, 'team.owner')) return { refused: 'owner_only' };
  if ((to.role ?? target.role) === 'owner' && (to.lastDay ?? null) !== null) return { refused: 'owner_no_last_day' };
  const makesOrRemovesOwner =
    owner &&
    (action === 'invite' ||
      action === 'remove' ||
      (action === 'change_role' && to.role !== undefined && to.role !== target.role));
  const permission = makesOrRemovesOwner ? 'team.owner' : 'team.manage';
  return { permission, secondPerson: needsSecondPerson(actor.role, permission) };
}

/**
 * An Owner invitation is sent again only while its link is still open: once its 7 days have passed, the agreement
 * behind it has run out with it, and it must be asked for again through a second person (ADR-029 point 8).
 */
export const resendNeedsAsking = (role: OperatorRole, open: boolean): boolean => role === 'owner' && !open;

/** Whether open support requests can be handed to someone holding `role` now (null: not on the team). */
export const mayReceiveWork = (role: OperatorRole | null): boolean =>
  role !== null && operatorMay(role, 'support.answer');
