// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { needsSecondPerson, OPERATOR_ACTIONS, OPERATOR_ROLES, operatorMay } from '@credalent/ops';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OperatorRoles } from '@/features/ops/components/OperatorRoles.tsx';
import { OperatorTeam, TeamNotes, TeamTabs } from '@/features/ops/components/OperatorTeam.tsx';
import { roleHolders, type TeamRow } from '@/features/ops/domain/team.ts';
import { OperatorTeamClient } from './OperatorTeamClient.tsx';

// AIV-P2-201: the operator team list and the roles page; AIV-P2-202: its invitations. Synthetic people (personas.md);
// 10:00 Gulf time on 26 Dec.
afterEach(cleanup);
// The server actions are replaced: what each does is tests/integration/src/ops-team.test.ts.
const actions = vi.hoisted(() => ({
  resend: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, link: null })),
  takeBack: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, link: null })),
  copy: vi.fn(async (_link: string) => {}),
}));
vi.mock('@/features/ops/services/team.ts', () => ({
  resendInvitationAction: actions.resend,
  takeBackInvitationAction: actions.takeBack,
}));
vi.mock('@/features/ops/services/copyLink.ts', () => ({ copyLink: actions.copy }));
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

const NOW = new Date('2026-12-26T06:00:00Z');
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
  person('Pia Platform', 'owner', {
    you: true,
    mfaAt: new Date('2026-12-25T13:05:00Z'),
    lastActiveAt: new Date('2026-12-26T05:58:00Z'),
  }),
  person('Theo Platform', 'owner', { lastActiveAt: new Date('2026-12-25T10:00:00Z') }),
  person('Rania K', 'support', {
    mfaAt: new Date('2026-12-26T05:20:00Z'),
    lastActiveAt: new Date('2026-12-20T05:00:00Z'),
  }),
  person('Tom B', 'support', { paused: true }),
];

const Team = ({ rows = team, emails = true }: { rows?: TeamRow[]; emails?: boolean }) => (
  <OperatorTeamClient rows={rows} now={NOW} emails={emails} />
);
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const cellsOf = (name: string) =>
  within(screen.getByRole('row', { name: new RegExp(name) }))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('Scenario: The team list', () => {
  it('shows each person with role and last active, and her own row reads "Pia Platform (you)"', () => {
    show(<Team />);
    const table = screen.getByRole('table', { name: 'The platform team' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Person', 'Email', 'Role', 'Two-step sign-in', 'Last active', 'Actions']);
    expect(cellsOf('Pia Platform')).toEqual([
      'PPPia Platform (you)',
      'pia.platform@example.com',
      'Owner',
      'On, last used yesterday 17:05 Gulf time',
      'Today 09:58 Gulf time',
      'Open',
    ]);
    expect(cellsOf('Theo Platform').slice(2, 5)).toEqual(['Owner', 'Not used yet', 'Yesterday 14:00 Gulf time']);
    expect(cellsOf('Rania K').at(-2)).toBe('20 December 2026');
  });

  it('choosing "Support and quality" shows the two support people only, by keyboard, with the counts on the filters', async () => {
    show(<Team />);
    const filters = screen.getByRole('radiogroup', { name: 'Filter the team' });
    expect(within(filters).getByRole('radio', { name: /^All/ }).closest('label')?.textContent).toBe('All 4');
    expect(
      within(filters)
        .getByRole('radio', { name: /^Owners/ })
        .closest('label')?.textContent,
    ).toBe('Owners 2');
    within(filters).getByRole('radio', { name: /^All/ }).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
    expect((within(filters).getByRole('radio', { name: /^Support and quality/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[1]?.textContent),
    ).toEqual(['rania.k@example.com', 'tom.b@example.com']);
  });

  it('a paused person says so with a word, not only a colour; the page has no axe violation', async () => {
    const { container } = show(
      <>
        <TeamTabs current="people" />
        <Team />
        <TeamNotes />
      </>,
    );
    expect(cellsOf('Tom B')[2]).toBe('SupportPaused');
    expect(screen.getByRole('link', { name: 'People' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Roles' }).getAttribute('href')).toBe('/ops/team/roles');
    expect(screen.getByRole('complementary', { name: 'Rules of this team' }).textContent).toContain(
      'Always two owners',
    );
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('more than ten people are paged, 10 a page', async () => {
    show(<Team rows={Array.from({ length: 12 }, (_, i) => person(`Person ${i + 1}`, 'sales'))} />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });
});

// AIV-P2-202 and AIV-P2-203: "Open" on a person, and the invitations nobody has accepted yet.
describe('Scenario: Invite two people (the list shows each as invited)', () => {
  const ID = '0190d4a2-0000-7000-8000-0000000000a1';
  const invited = (email: string, over: Partial<NonNullable<TeamRow['invited']>> = {}) =>
    person(email, 'sales', {
      key: `invitation-${email}`,
      name: null,
      email,
      openId: null,
      invited: {
        by: 'Pia Platform',
        at: new Date('2026-12-25T10:00:00Z'),
        expired: false,
        may: { sendAgain: true, takeBack: true },
        ...over,
      },
    });
  const rows = [
    person('Rania K', 'support', { openId: ID }),
    person('Theo Platform', 'owner', { openId: null }),
    invited('adam@example.com'),
    invited('priya@example.com', { expired: true }),
  ];

  it('reads "Invited by Pia Platform", "Sales", "Not joined yet", under All and Invited', async () => {
    show(<Team rows={rows} />);
    expect(cellsOf('adam@example.com')).toEqual([
      'AInvited by Pia Platform',
      'adam@example.com',
      'Sales',
      'Not joined yet',
      'Invited yesterday 14:00 Gulf time',
      'Send againTake back',
    ]);
    expect(cellsOf('priya@example.com')[3]).toBe('Not joined, link expired');
    await userEvent.click(screen.getByRole('radio', { name: /^Invited/ }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    await userEvent.click(screen.getByRole('radio', { name: /^Sales and marketing/ }));
    expect(screen.getByText('Nobody on the team is in this group.')).toBeTruthy();
  });

  it('"Open" goes to the person by their team row’s id, never an email; a person with no row has none', () => {
    show(<Team rows={rows} />);
    expect(screen.getByRole('link', { name: 'Open Rania K' }).getAttribute('href')).toBe(`/ops/team/${ID}`);
    expect(screen.queryByRole('link', { name: 'Open Theo Platform' })).toBeNull();
    for (const link of screen.getAllByRole('link')) expect(link.getAttribute('href')).not.toContain('@');
  });

  it('"Send again" sends at once and says the old link no longer works', async () => {
    show(<Team rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send the invitation to adam@example.com again' }));
    expect(actions.resend).toHaveBeenCalledWith({ invitationId: 'invitation-adam@example.com' });
    expect(screen.getByRole('status').textContent).toBe(
      'A new invitation was sent to adam@example.com. The old link no longer works.',
    );
  });

  it('where no email is sent, "New link" shows the link once, to copy', async () => {
    actions.resend.mockResolvedValueOnce({ ok: true, link: 'https://credalent.example/invite/team?token=c3lu' });
    show(<Team rows={rows} emails={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Make a new link for adam@example.com' }));
    const link = screen.getByRole('textbox', { name: 'Invitation link for adam@example.com' }) as HTMLInputElement;
    expect(link.value).toBe('https://credalent.example/invite/team?token=c3lu');
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(actions.copy).toHaveBeenCalledWith('https://credalent.example/invite/team?token=c3lu');
  });

  it('"Take back" asks first, by keyboard, and Cancel sends nothing', async () => {
    show(<Team rows={rows} />);
    screen.getByRole('button', { name: 'Take back the invitation to adam@example.com' }).focus();
    await userEvent.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Take back the invitation to adam@example.com?' });
    expect(dialog.textContent).toContain('The link stops working at once.');
    // Focus starts on Cancel, never on the button that takes it back.
    expect(document.activeElement?.textContent).toBe('Cancel');
    await userEvent.keyboard('{Enter}');
    expect(actions.takeBack).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Take back the invitation to adam@example.com' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take back' }));
    expect(actions.takeBack).toHaveBeenCalledWith({ invitationId: 'invitation-adam@example.com' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('The invitation to adam@example.com was taken back.');
  });

  it('an invitation already accepted or taken back says so, and nothing changed', async () => {
    actions.resend.mockResolvedValueOnce({ ok: false, error: 'gone' });
    show(<Team rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send the invitation to adam@example.com again' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'The invitation to adam@example.com was already accepted or taken back. Nothing changed.',
    );
  });

  it('a row offers only what the viewer may do: nothing on an Owner invitation for an Admin, no "Send again" once an Owner invitation ran out', () => {
    show(
      <Team
        rows={[
          invited('sami@example.com', { may: { sendAgain: false, takeBack: false } }),
          invited('zain@example.com', { expired: true, may: { sendAgain: false, takeBack: true } }),
        ]}
      />,
    );
    expect(cellsOf('sami@example.com').at(-1)).toBe('');
    expect(cellsOf('zain@example.com').at(-1)).toBe('Take back');
  });

  it('an Owner invitation that ran out says it must be asked for again', async () => {
    actions.resend.mockResolvedValueOnce({ ok: false, error: 'expired' });
    show(<Team rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send the invitation to adam@example.com again' }));
    expect(screen.getByRole('alert').textContent).toContain('ran out, so it cannot be sent again');
  });

  it('has no axe violation with invited rows', async () => {
    const { container } = show(<Team rows={rows} />);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});

describe('Scenario: Two-step sign-in states what is known', () => {
  it('Rania, who used a second factor today at 09:20, and Tom, who never has', () => {
    show(<Team />);
    expect(cellsOf('Rania K')[3]).toBe('On, last used today 09:20 Gulf time');
    expect(cellsOf('Tom B')[3]).toBe('Not used yet');
  });
});

describe('Scenario Outline: States', () => {
  it('loading: a skeleton of the table', () => {
    show(<OperatorTeam state={{ loading: true }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading the team…');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('failed: an error with "Try again"', async () => {
    const onRetry = vi.fn();
    show(<OperatorTeam state={{ onRetry }} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the team. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('empty on Invited: "Nobody is waiting to join."', async () => {
    show(<Team />);
    await userEvent.click(screen.getByRole('radio', { name: /^Invited/ }));
    expect(screen.getByText('Nobody is waiting to join.')).toBeTruthy();
  });
});

describe('Scenario: The roles table matches the server', () => {
  const WORDS = { yes: 'Yes', second: 'Only when a second person agrees', no: 'No' };

  it('each row marks "Yes", "Only when a second person agrees" or no, exactly as the permission map says', () => {
    show(<OperatorRoles holders={roleHolders(team)} />);
    const rows = within(screen.getByRole('table', { name: 'Side by side' })).getAllByRole('row');
    expect(
      within(rows[0] as HTMLElement)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['What they can do', 'Owner', 'Admin', 'Sales', 'Marketing', 'Support', 'Quality', 'View only']);
    expect(rows).toHaveLength(OPERATOR_ACTIONS.length + 1);
    OPERATOR_ACTIONS.forEach((action, i) => {
      const cells = within(rows[i + 1] as HTMLElement)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
      // Read from the server's own functions, not from the table's model.
      expect([action, ...cells.slice(1)]).toEqual([
        action,
        ...OPERATOR_ROLES.map((role) =>
          !operatorMay(role, action) ? WORDS.no : needsSecondPerson(role, action) ? WORDS.second : WORDS.yes,
        ),
      ]);
      expect(cells[0]).not.toBe('');
    });
    expect(within(rows[6] as HTMLElement).getAllByRole('cell')[0]?.textContent).toBe('Suspend a workspace');
  });

  it('reads "No role can see candidates.", names who holds each role, "Nobody yet" for none, with no axe violation', async () => {
    const { container } = show(<OperatorRoles holders={roleHolders(team)} />);
    expect(screen.getByText('No role can see candidates.')).toBeTruthy();
    const cards = within(screen.getByRole('list', { name: 'Who holds what' })).getAllByRole('listitem');
    expect(cards.map((card) => card.textContent)).toEqual([
      'OwnerRuns Credalent. At least two people.Pia Platform, Theo Platform',
      'AdminRuns things day to day.Nobody yet',
      'SalesBrings in new companies.Nobody yet',
      'MarketingTells people what is new.Nobody yet',
      'SupportAnswers people who ask for help.Rania K, Tom B',
      'QualityKeeps skills and scoring right.Nobody yet',
      'View onlyReads numbers. For managers and auditors.Nobody yet',
    ]);
    expect(
      within(screen.getByRole('list', { name: 'What the marks mean' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Yes', 'Only when a second person agrees', 'No']);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
