import { describe, expect, it } from 'vitest';
import { activeRole } from './operators.ts';
import { hashToken, invitationExpiry, invitationOpen, newToken } from './invitations.ts';
import { OPERATOR_ROLES, type OperatorRole } from './permissions.ts';
import {
  isConfiguredOwner,
  mayReceiveWork,
  TEAM_ACTIONS,
  teamRule,
  type TeamAction,
  type TeamTarget,
} from './teamRules.ts';

// AIV-P2-202, AIV-P2-203 (ADR-029 points 2, 6 and 8): who may act on whom in the operator team. Synthetic cast.
const PIA = 'pia';
const person = (role: OperatorRole, userId: string | null = 'rania'): TeamTarget => ({
  userId,
  role,
  configured: false,
});
const rule = (
  actor: OperatorRole,
  action: TeamAction,
  target: OperatorRole,
  to?: { role?: OperatorRole; lastDay?: string | null },
) => teamRule({ userId: PIA, role: actor }, action, person(target), to);
const alone = { permission: 'team.manage', secondPerson: false };
const two = { permission: 'team.owner', secondPerson: true };

describe('the team rules, one by one', () => {
  it('only roles that manage the team act at all', () => {
    for (const role of ['sales', 'marketing', 'support', 'quality', 'view_only'] as const)
      for (const action of TEAM_ACTIONS) expect(rule(role, action, 'sales')).toEqual({ refused: 'role_refused' });
  });

  // SAFETY: mutation check: removed the `owner_only` line from teamRule -> this test failed
  it('an Admin never invites, changes, pauses, removes or signs out an Owner, nor makes one', () => {
    for (const action of TEAM_ACTIONS) expect(rule('admin', action, 'owner')).toEqual({ refused: 'owner_only' });
    expect(rule('admin', 'change_role', 'sales', { role: 'owner' })).toEqual({ refused: 'owner_only' });
    expect(rule('admin', 'invite', 'owner')).toEqual({ refused: 'owner_only' });
  });

  it('an Admin does everything else to everyone else, alone', () => {
    for (const action of TEAM_ACTIONS) expect(rule('admin', action, 'admin', { role: 'sales' })).toEqual(alone);
  });

  it('making or removing an Owner needs a second person, even for an Owner', () => {
    expect(rule('owner', 'invite', 'owner')).toEqual(two);
    expect(rule('owner', 'remove', 'owner')).toEqual(two);
    expect(rule('owner', 'change_role', 'admin', { role: 'owner' })).toEqual(two);
    expect(rule('owner', 'change_role', 'owner', { role: 'admin' })).toEqual(two);
  });

  it('an Owner pauses, resumes and signs out an Owner alone, and sends an agreed invitation again or takes it back', () => {
    for (const action of ['pause', 'resume', 'sign_out', 'resend', 'take_back'] as const)
      expect(rule('owner', action, 'owner')).toEqual(alone);
  });

  // SAFETY: mutation check: removed the `self` line from teamRule -> this test failed
  it('nobody changes their own role, pauses or removes themselves; signing oneself out is allowed', () => {
    const me = { userId: PIA, role: 'admin' as const };
    for (const action of ['change_role', 'pause', 'resume', 'remove'] as const)
      expect(teamRule(me, action, person('admin', PIA), { role: 'sales' })).toEqual({ refused: 'self' });
    expect(teamRule(me, 'sign_out', person('admin', PIA))).toEqual(alone);
  });

  it('an Owner named in configuration cannot be changed here, by anyone; they can be signed out', () => {
    const configured = { userId: 'theo', role: 'owner' as const, configured: true };
    const pia = { userId: PIA, role: 'owner' as const };
    for (const action of ['change_role', 'pause', 'resume', 'remove'] as const)
      expect(teamRule(pia, action, configured, { role: 'admin' })).toEqual({ refused: 'configured_owner' });
    expect(teamRule(pia, 'sign_out', configured)).toEqual(alone);
    expect(isConfiguredOwner({ email: 'theo.platform@example.com', fromConfig: false }, new Set())).toBe(false);
    expect(isConfiguredOwner({ email: 'theo.platform@example.com', fromConfig: true }, new Set())).toBe(true);
    expect(
      isConfiguredOwner(
        { email: 'theo.platform@example.com', fromConfig: false },
        new Set(['theo.platform@example.com']),
      ),
    ).toBe(true);
  });

  it('an Owner has no last day', () => {
    expect(rule('owner', 'invite', 'owner', { lastDay: '2027-01-31' })).toEqual({ refused: 'owner_no_last_day' });
    expect(rule('owner', 'invite', 'sales', { lastDay: '2027-01-31' })).toEqual(alone);
  });

  it('open work goes only to someone who answers support now', () => {
    expect(OPERATOR_ROLES.filter(mayReceiveWork)).toEqual(['owner', 'admin', 'support']);
    expect(mayReceiveWork(null)).toBe(false);
  });
});

describe('every actor role, target role and action', () => {
  const cases = OPERATOR_ROLES.flatMap((actor) =>
    OPERATOR_ROLES.flatMap((target) => TEAM_ACTIONS.map((action) => [actor, action, target] as const)),
  );
  it.each(cases)('%s may %s a person who is %s, or not', (actor, action, target) => {
    const ruling = rule(actor, action, target);
    // The table, said a second way: who acts, on whom, and whether it makes or removes an Owner.
    const expected =
      actor !== 'owner' && actor !== 'admin'
        ? { refused: 'role_refused' }
        : target === 'owner' && actor === 'admin'
          ? { refused: 'owner_only' }
          : target === 'owner' && (action === 'invite' || action === 'remove')
            ? two
            : alone;
    expect(ruling).toEqual(expected);
  });

  it.each(OPERATOR_ROLES.flatMap((from) => OPERATOR_ROLES.map((to) => [from, to] as const)))(
    'an Owner changes %s to %s with a second person only when an Owner is made or unmade',
    (from, to) => {
      expect(rule('owner', 'change_role', from, { role: to })).toEqual(
        (from === 'owner') !== (to === 'owner') ? two : alone,
      );
    },
  );
});

describe('an invitation link', () => {
  const sent = new Date('2026-12-26T09:00:00.000Z');
  const invitation = { acceptedAt: null, revokedAt: null, expiresAt: invitationExpiry(sent) };

  it('works for 7 days and not a moment longer', () => {
    expect(invitation.expiresAt.toISOString()).toBe('2027-01-02T09:00:00.000Z');
    expect(invitationOpen(invitation, new Date('2027-01-02T08:59:59.999Z'))).toBe(true);
    expect(invitationOpen(invitation, new Date('2027-01-02T09:00:00.000Z'))).toBe(false);
  });

  it('is closed once accepted or taken back', () => {
    expect(invitationOpen({ ...invitation, acceptedAt: sent }, sent)).toBe(false);
    expect(invitationOpen({ ...invitation, revokedAt: sent }, sent)).toBe(false);
  });

  it('is stored as its SHA-256 only, and no two links are alike', () => {
    const token = newToken();
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(newToken()).not.toBe(token);
  });
});

describe('the last day, on the injected clock', () => {
  const adam = { role: 'sales' as const, paused: false, lastDay: '2027-01-31' };
  it('access works through 31 January and stops at 00:00 UTC on 1 February', () => {
    expect(activeRole(adam, new Date('2027-01-31T23:59:59.999Z'))).toBe('sales');
    expect(activeRole(adam, new Date('2027-02-01T00:00:00.000Z'))).toBeNull();
  });
});
