import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { needsSecondPerson, OPERATOR_ACTIONS, OPERATOR_ROLES, operatorMay } from '@credalent/ops';
import { describe, expect, it } from 'vitest';
import {
  dayWord,
  inTeamFilter,
  ROLE_TABLE,
  roleCan,
  roleHolders,
  TEAM_FILTERS,
  UNBUILT_ACTIONS,
  type TeamRow,
} from './team.ts';

// AIV-P2-201: the team list's filters and the roles table. Synthetic people (personas.md).
const person = (name: string, role: TeamRow['role'], over: Partial<TeamRow> = {}): TeamRow => ({
  key: name,
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  role,
  paused: false,
  mfaAt: null,
  lastActiveAt: null,
  you: false,
  openId: name,
  ...over,
});
const team = [
  person('Pia Platform', 'owner', { you: true }),
  person('Theo Platform', 'owner'),
  person('Lina H', 'admin'),
  person('Adam W', 'sales'),
  person('Priya N', 'marketing'),
  person('Rania K', 'support'),
  person('Nadia S', 'quality'),
  person('Vera V', 'view_only'),
];

describe('Scenario: The team list (filters and counts)', () => {
  it('counts each filter; "Support and quality" shows Rania K and Nadia S only, "Invited" nobody', () => {
    expect(TEAM_FILTERS.map((filter) => [filter, inTeamFilter(team, filter).length])).toEqual([
      ['all', 8],
      ['owners', 2],
      ['admins', 1],
      ['sales_marketing', 2],
      ['support_quality', 2],
      ['invited', 0],
    ]);
    expect(inTeamFilter(team, 'support_quality').map((row) => row.name)).toEqual(['Rania K', 'Nadia S']);
  });

  it('the role cards name who holds each role, by email when they have no name yet', () => {
    const holders = roleHolders([...team, person('x', 'sales', { name: null, email: 'zain@example.com' })]);
    expect(holders.owner).toEqual(['Pia Platform', 'Theo Platform']);
    expect(holders.sales).toEqual(['Adam W', 'zain@example.com']);
    expect(roleHolders([]).view_only).toEqual([]);
  });
});

// AIV-P2-202: an invitation that nobody has accepted yet.
const invited = (email: string, role: TeamRow['role']) =>
  person(email, role, {
    name: null,
    email,
    openId: null,
    invited: {
      by: 'Pia Platform',
      at: new Date('2026-12-25T10:00:00Z'),
      expired: false,
      may: { sendAgain: true, takeBack: true },
    },
  });
describe('Scenario: Invite two people (the list)', () => {
  const rows = [...team, invited('adam@example.com', 'sales'), invited('priya@example.com', 'sales')];

  it('an invitation shows under "All" and "Invited" only, never under its role or on a role card', () => {
    expect(inTeamFilter(rows, 'all')).toHaveLength(10);
    expect(inTeamFilter(rows, 'invited').map((row) => row.email)).toEqual(['adam@example.com', 'priya@example.com']);
    expect(inTeamFilter(rows, 'sales_marketing').map((row) => row.name)).toEqual(['Adam W', 'Priya N']);
    expect(roleHolders(rows).sales).toEqual(['Adam W']);
  });
});

describe("a role's lists on the add-people form and a person's page", () => {
  it('come from the permission map: what the role does alone, only with a second person, and cannot', () => {
    const sales = roleCan('sales');
    // The map grows with the console; the loop below holds every action to it.
    expect(sales.yes).toEqual(expect.arrayContaining(['console.open', 'workspaces.view']));
    expect(sales.yes).not.toContain('support.answer');
    expect(sales.second_person).toEqual([]);
    expect(sales.no).toContain('support.answer');
    expect(roleCan('owner').second_person).toEqual([
      'workspaces.suspend',
      'news.send_many',
      'master_data.publish',
      'team.owner',
      'company.owner',
    ]);
    expect(roleCan('owner').no).toEqual([]);
    for (const role of OPERATOR_ROLES)
      for (const [cell, actions] of Object.entries(roleCan(role)))
        for (const action of actions)
          expect([role, action, cell]).toEqual([
            role,
            action,
            !operatorMay(role, action) ? 'no' : needsSecondPerson(role, action) ? 'second_person' : 'yes',
          ]);
  });

  // An action is built when a server entry names it. The app's source is read, so adding the first check of an action
  // (or removing the last) fails here until UNBUILT_ACTIONS says the same.
  it('leave out exactly the actions that no page or server action checks yet', () => {
    const src = join(import.meta.dirname, '../../..');
    const sources = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith('ops/domain/team.ts'))
      .map((file) => readFileSync(join(src, file), 'utf8'))
      .join('\n');
    expect(OPERATOR_ACTIONS.filter((action) => !sources.includes(`'${action}'`))).toEqual(UNBUILT_ACTIONS);
    for (const role of OPERATOR_ROLES)
      expect(Object.values(roleCan(role)).flat().toSorted()).toEqual(
        OPERATOR_ACTIONS.filter((action) => !UNBUILT_ACTIONS.includes(action)).toSorted(),
      );
  });
});

describe('dayWord', () => {
  const now = new Date('2026-12-26T06:00:00Z'); // 10:00 in Dubai
  it("tells today from yesterday by the viewer's day, not UTC's", () => {
    expect(dayWord(new Date('2026-12-26T05:20:00Z'), now, 'Asia/Dubai')).toBe('today');
    // 23:30 UTC on the 25th is 03:30 on the 26th in Dubai.
    expect(dayWord(new Date('2026-12-25T23:30:00Z'), now, 'Asia/Dubai')).toBe('today');
    expect(dayWord(new Date('2026-12-25T10:00:00Z'), now, 'Asia/Dubai')).toBe('yesterday');
    expect(dayWord(new Date('2026-12-20T10:00:00Z'), now, 'Asia/Dubai')).toBe('earlier');
  });
});

describe('Scenario: The roles table matches the server', () => {
  it('has one row per action of the permission map, in its order, and one cell per role', () => {
    expect(ROLE_TABLE.map((row) => row.action)).toEqual(OPERATOR_ACTIONS);
    for (const { action, cells } of ROLE_TABLE)
      for (const role of OPERATOR_ROLES)
        expect([action, role, cells[role]]).toEqual([
          action,
          role,
          !operatorMay(role, action) ? 'no' : needsSecondPerson(role, action) ? 'second_person' : 'yes',
        ]);
  });

  // The page fails to render a row or a card whose words are missing, so the message file must name every one.
  it('every action and every role has its words in the message file', () => {
    const messages = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../../../../packages/i18n/messages/en.json'), 'utf8'),
    ) as { ops: { team: { actions: Record<string, Record<string, string>>; roles: Record<string, unknown> } } };
    const { actions, roles } = messages.ops.team;
    const missing = [
      ...OPERATOR_ACTIONS.filter((action) => {
        const [group = '', name = ''] = action.split('.');
        return typeof actions[group]?.[name] !== 'string';
      }),
      ...OPERATOR_ROLES.filter((role) => {
        const words = roles[role] as { name?: unknown; does?: unknown } | undefined;
        return typeof words?.name !== 'string' || typeof words.does !== 'string';
      }),
    ];
    expect(missing).toEqual([]);
  });
});
