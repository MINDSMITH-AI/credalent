// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { JOB_SCOPED_ROLES, PERMISSIONS } from '@credalent/workspaces';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TeamRoles } from '@/features/members/components/TeamRoles.tsx';
import { roleTable, type RoleCard } from '@/features/members/domain/members.ts';
import { TeamHeader } from './TeamHeader.tsx';

// AIV-P2-208: the team pages' shared header and the roles page (R-Team and R-Roles artboards).
afterEach(cleanup);
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const links = () => screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

describe('the team pages’ header', () => {
  it('People: the way back to Settings, "Team", whose team it is, the two ways to add people and the three tabs', async () => {
    show(await TeamHeader({ current: 'people', workspace: 'Meridian Talent', manages: true }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Team');
    expect(screen.getByText('Everyone who works in Meridian Talent')).toBeTruthy();
    expect(links()).toEqual([
      ['Settings', '/app/settings'],
      ['Add many at once', '/app/settings/members/import'],
      ['Add people', '/app/settings/members/new'],
      ['People', '/app/settings/members'],
      ['Groups', '/app/settings/groups'],
      ['Roles', '/app/settings/members/roles'],
    ]);
    expect(screen.getByRole('link', { name: 'People' }).getAttribute('aria-current')).toBe('page');
  });

  it('Roles for a recruiter: no "People" tab and no "Add people", which would only answer 403', async () => {
    show(await TeamHeader({ current: 'roles' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Roles');
    expect(screen.getByText('What each person can do in your workspace')).toBeTruthy();
    expect(links()).toEqual([['Settings', '/app/settings']]);
  });

  it("Roles for a group's leader: the Groups and Roles tabs, and no team list (AIV-P2-216)", async () => {
    show(await TeamHeader({ current: 'roles', leads: true }));
    expect(links()).toEqual([
      ['Settings', '/app/settings'],
      ['Groups', '/app/settings/groups'],
      ['Roles', '/app/settings/members/roles'],
    ]);
  });
});

const card = (role: RoleCard['role'], people: number, invited: number | null): RoleCard => ({
  role,
  people,
  invited,
  usesPlace: !JOB_SCOPED_ROLES.includes(role),
});
const marksOf = (name: string) =>
  within(screen.getByRole('row', { name: new RegExp(`^${name}`) }))
    .getAllByRole('cell')
    .slice(1)
    .map((cell) => cell.textContent);

describe('Scenario: The roles page shows what the code allows', () => {
  // A workspace still without an owner (ADR-029 point 10).
  const cards = [
    card('owner', 0, 0),
    card('admin', 1, 0),
    card('recruiter', 2, 1),
    card('hiring_owner', 2, 0),
    card('interviewer', 2, 1),
  ];
  const Roles = () => <TeamRoles cards={cards} table={roleTable(PERMISSIONS, JOB_SCOPED_ROLES)} />;
  it('five role cards with how many hold each and whether it uses a place; the owner card reads "Nobody yet"', () => {
    show(<Roles />);
    const list = screen.getByRole('list', { name: 'The five roles' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'OwnerThe company’s own account. One person.Nobody yetUses a place',
      'Workspace adminRuns the workspace with the owner.1 personUses a place',
      'RecruiterWorks on jobs from start to finish.2 people, 1 invitedUses a place',
      'Hiring ownerApproves the scoring guide and reviews decisions for their jobs.2 peopleAlways free',
      'InterviewerMeets the candidate.2 people, 1 invitedAlways free',
    ]);
  });

  it('a recruiter, who may not list invitations, sees the people only', () => {
    show(<TeamRoles cards={[card('recruiter', 2, null)]} table={[]} />);
    expect(screen.getByText('2 people')).toBeTruthy();
    expect(screen.queryByText(/invited/)).toBeNull();
  });

  it('"Approve the scoring guide" is marked for Owner, Admin, Recruiter and Hiring owner; "Plan and payments" for Owner only', () => {
    show(<Roles />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'What they can do',
      'Owner',
      'Workspace admin',
      'Recruiter',
      'Hiring owner',
      'Interviewer',
    ]);
    expect(marksOf('Approve the scoring guide')).toEqual(['Yes', 'Yes', 'Yes', 'Yes', 'No']);
    expect(marksOf('Plan and payments')).toEqual(['Yes', 'No', 'No', 'No', 'No']);
    expect(marksOf('See scores and evidence')).toEqual(['Yes', 'Yes', 'Yes', 'Yes', 'Own only']);
    expect(marksOf('Decide who goes forward')).toEqual(['Yes', 'Yes', 'Yes', 'No', 'No']);
  });

  it('keeps the artboard’s three groups and twelve rows, each mark with its word, and no axe violation', async () => {
    const { container } = show(<Roles />);
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Jobs', 'Candidates', 'Workspace']);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(1 + 3 + 12);
    expect(
      within(screen.getByRole('list', { name: 'What the marks mean' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Yes', 'Own only', 'No']);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});

// AIV-P1-801, R9: the trail ended in "Team" on the Roles page.
it.each([true, false])(
  'the Roles breadcrumb ends in "Roles"; "Team" is a link only for who may open it (%s)',
  async (manages) => {
    show(await TeamHeader({ current: 'roles', manages }));
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getAllByRole('listitem').at(-1)?.textContent).toContain('Roles');
    expect(trail.queryByRole('link', { name: 'Team' }) !== null).toBe(manages);
  },
);
