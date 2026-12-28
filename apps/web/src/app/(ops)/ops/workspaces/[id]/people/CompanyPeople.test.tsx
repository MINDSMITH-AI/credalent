// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';
import type { CompanyPeopleView, CompanyPersonRow } from '@/features/ops/domain/companyPeople.ts';
import { CompanyPeopleClient } from './CompanyPeopleClient.tsx';

// AIV-P2-204: the people of a customer company, with their filter, "Help to sign in" and "Send again". Synthetic people
// (A-WorkspacePeople.dc.html, personas.md); 10:00 Gulf time on 26 Dec.
afterEach(cleanup);
// The server actions are replaced: what each does is tests/integration/src/company-people.test.ts.
const actions = vi.hoisted(() => ({
  help: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  again: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
vi.mock('@/features/ops/services/companyPeople.ts', () => ({
  helpToSignInAction: actions.help,
  resendCompanyInvitationAction: actions.again,
}));
// The two cards' actions (AIV-P2-205) are never called here: the cards are features/ops/components/CompanyCards.test.tsx.
vi.mock('@/features/ops/services/company.ts', () => ({
  previewPlacesAction: vi.fn(),
  givePlacesAction: vi.fn(),
  askOwnerChangeAction: vi.fn(),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => vi.clearAllMocks());

const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const NOW = new Date('2026-12-26T06:00:00Z');
const member = (name: string, role: string, lastActiveAt: Date | null = null): CompanyPersonRow => ({
  key: name,
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  role,
  lastActiveAt,
  place: 'used',
  paused: false,
});
const invited = (email: string, role: string, by: string | null, expired: boolean): CompanyPersonRow => ({
  key: email,
  name: null,
  email,
  role,
  lastActiveAt: null,
  place: 'not_yet',
  paused: false,
  invited: { by, at: new Date('2026-12-24T06:00:00Z'), expired },
});
const people = [
  member('Ayesha Perera', 'owner', new Date('2026-12-26T05:58:00Z')),
  member('Olivia Thompson', 'recruiter', new Date('2026-12-25T10:00:00Z')),
  member('Yara R', 'admin', new Date('2026-12-26T06:05:00Z')),
  member('Maya Haddad', 'hiring_owner'),
  member('Dana A', 'interviewer', new Date('2026-12-22T06:00:00Z')),
  invited('hana@example.com', 'recruiter', 'Ayesha Perera', false),
  invited('sofia@example.com', 'interviewer', null, true),
];

const People = ({ rows = people, help = 'on' }: { rows?: CompanyPersonRow[]; help?: CompanyPeopleView['help'] }) => (
  <CompanyPeopleClient workspaceId={WORKSPACE} rows={rows} now={NOW} help={help} />
);
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const cellsOf = (name: string) =>
  within(rowOf(name))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('Scenario: The people of one company', () => {
  it('shows names, emails, roles, last active and place for members and open invitations', () => {
    show(<People />);
    const table = screen.getByRole('table', { name: 'The people in this company' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Person', 'Email', 'Role', 'Last active', 'Place', 'Help']);
    expect(cellsOf('Olivia Thompson')).toEqual([
      'OTOlivia Thompson',
      'olivia.thompson@example.com',
      'Recruiter',
      'Yesterday 14:00 Gulf time',
      'Used',
      'Help to sign in',
    ]);
    expect(cellsOf('Yara R').slice(2, 5)).toEqual(['Workspace admin', 'Today 10:05 Gulf time', 'Used']);
    expect(cellsOf('ayesha.perera@example.com')[2]).toBe('Owner');
    expect(cellsOf('Maya Haddad').slice(2, 5)).toEqual(['Hiring owner', 'Not seen yet', 'Used']);
    expect(cellsOf('Dana A')[3]).toBe('22 December 2026');
    expect(cellsOf('hana@example.com')).toEqual([
      'HInvited by Ayesha Perera',
      'hana@example.com',
      'Recruiter',
      'Invited 24 December 2026',
      'Not yet',
      'Send again',
    ]);
  });

  it('an invitation whose link ended says so with an icon and words, not only a colour', () => {
    show(<People />);
    expect(cellsOf('sofia@example.com').slice(2, 5)).toEqual(['Interviewer', 'Link ended', 'Not yet']);
    expect(
      within(rowOf('sofia@example.com')).getByText('Link ended').closest('span')?.querySelector('svg'),
    ).not.toBeNull();
  });

  it('a hiring owner or an interviewer reads "Free", and a paused person says so with an icon and a word', () => {
    show(
      <People
        rows={[
          { ...member('Maya Haddad', 'hiring_owner'), place: 'free' },
          { ...member('Karim M', 'recruiter'), paused: true },
        ]}
      />,
    );
    expect(cellsOf('Maya Haddad')[4]).toBe('Free');
    expect(cellsOf('Karim M').slice(2, 5)).toEqual(['RecruiterPaused', 'Not seen yet', 'Used']);
    expect(within(rowOf('Karim M')).getByText('Paused').closest('span')?.querySelector('svg')).not.toBeNull();
  });

  it('a workspace role the page has no word for is shown as stored, and the page does not break', () => {
    show(<People rows={[member('Zed Q', 'auditor')]} />);
    expect(cellsOf('Zed Q')[2]).toBe('auditor');
  });

  it('shows no job, candidate, CV or score: the side card says what an operator can and cannot do', () => {
    const { container } = show(<People />);
    expect(container.textContent).not.toMatch(/\bjobs?\b|\bCV\b|backed|evidence/i);
    expect(screen.getByRole('heading', { name: 'You can' })).toBeTruthy();
    expect(screen.getByText('See their candidates or scores')).toBeTruthy();
  });

  it('filters by keyboard, with the counts on the filters; "Owner and admins" holds the Owner and the admin', async () => {
    show(<People />);
    const filters = screen.getByRole('radiogroup', { name: 'Show' });
    const label = (name: RegExp) => within(filters).getByRole('radio', { name }).closest('label')?.textContent;
    expect(label(/^All/)).toBe('All 7');
    expect(label(/^Owner and admins/)).toBe('Owner and admins 2');
    expect(label(/^Invited/)).toBe('Invited 2');
    within(filters).getByRole('radio', { name: /^All/ }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0]?.textContent),
    ).toEqual(['APAyesha Perera', 'YRYara R']);
    await userEvent.click(within(filters).getByRole('radio', { name: /^Invited/ }));
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('a long company is 10 rows a page, with the shared pager', async () => {
    const many = Array.from({ length: 23 }, (_, i) => member(`Member ${String(i + 1).padStart(2, '0')}`, 'recruiter'));
    show(<People rows={many} />);
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('1–10 of 23')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('11–20 of 23')).toBeTruthy();
    expect(screen.getByRole('row', { name: /Member 11/ })).toBeTruthy();
  });

  it('has no axe violation', async () => {
    const { container } = show(<People />);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});

describe('Scenario: Help someone sign in', () => {
  it('previews first, sends on confirm for that member of that workspace, and the button reads "Email sent"', async () => {
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Help to sign in: Olivia Thompson' }));
    expect(actions.help).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Help Olivia Thompson sign in?' });
    expect(dialog.textContent).toContain(
      'Olivia Thompson gets one email with the sign-in page and how to set a new password. It holds no password and no link that signs anyone in.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send the email' }));
    expect(actions.help.mock.calls).toEqual([[{ workspaceId: WORKSPACE, userId: 'Olivia Thompson' }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
    const sent = within(rowOf('Olivia Thompson')).getByRole('button', { name: 'Email sent: Olivia Thompson' });
    expect(sent.textContent).toBe('Email sent');
    expect((sent as HTMLButtonElement).disabled).toBe(true);
  });

  it('by keyboard: Enter opens the preview, Escape closes it and nothing is sent', async () => {
    show(<People />);
    screen.getByRole('button', { name: 'Help to sign in: Yara R' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Help Yara R sign in?' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.help).not.toHaveBeenCalled();
    expect(within(rowOf('Yara R')).getByRole('button').textContent).toBe('Help to sign in');
  });

  it('within the hour: says that nothing was sent, and the button still reads "Email sent"', async () => {
    actions.help.mockResolvedValueOnce({ ok: false, error: 'limited' });
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Help to sign in: Olivia Thompson' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the email' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'Olivia Thompson got this email less than an hour ago. Nothing was sent.',
    );
    expect(within(rowOf('Olivia Thompson')).getByRole('button').textContent).toBe('Email sent');
  });

  it('a person who is no longer in the company: says so, and the button is as it was', async () => {
    actions.help.mockResolvedValueOnce({ ok: false, error: 'gone' });
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Help to sign in: Olivia Thompson' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the email' }));
    expect(screen.getByRole('alert').textContent).toContain('Nothing was sent.');
    expect(within(rowOf('Olivia Thompson')).getByRole('button').textContent).toBe('Help to sign in');
  });
});

describe('Scenario: Send an invitation again', () => {
  it('sends at once for that invitation, the button reads "Email sent", and no link is shown', async () => {
    const { container } = show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Send again: the invitation to sofia@example.com' }));
    expect(actions.again.mock.calls).toEqual([[{ workspaceId: WORKSPACE, invitationId: 'sofia@example.com' }]]);
    expect(within(rowOf('sofia@example.com')).getByRole('button').textContent).toBe('Email sent');
    expect(container.textContent).not.toMatch(/https?:|token/);
    expect(container.querySelector('input')?.getAttribute('type')).not.toBe('text');
  });

  it('no place free: says the company must free a place or get more, and the button is offered again', async () => {
    actions.again.mockResolvedValueOnce({ ok: false, error: 'places_full' });
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Send again: the invitation to sofia@example.com' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'The invitation to sofia@example.com had ended and this company has no place free. It must free a place or get more places first. Nothing was sent.',
    );
    expect(within(rowOf('sofia@example.com')).getByRole('button').textContent).toBe('Send again');
  });

  it('a help confirmed while another email is still on its way is not sent, and the page says so', async () => {
    const waiting = Promise.withResolvers<unknown>();
    actions.again.mockImplementationOnce(() => waiting.promise);
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Send again: the invitation to hana@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Help to sign in: Olivia Thompson' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the email' }));
    expect(actions.help).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Another email was still being sent, so this one was not. Try again.',
    );
    expect(within(rowOf('Olivia Thompson')).getByRole('button').textContent).toBe('Help to sign in');
    await act(async () => waiting.resolve({ ok: true }));
  });

  it('a failed send says so and offers the button again', async () => {
    actions.again.mockRejectedValueOnce(new Error('network'));
    show(<People />);
    await userEvent.click(screen.getByRole('button', { name: 'Send again: the invitation to hana@example.com' }));
    expect(screen.getByRole('alert').textContent).toBe('That did not go through. Nothing was sent.');
    expect(within(rowOf('hana@example.com')).getByRole('button').textContent).toBe('Send again');
  });
});

describe('who is offered the sends', () => {
  it('a role that may not send (Sales) sees the list with no Help column and no button', () => {
    show(<People help={null} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Help');
    expect(screen.queryByRole('button', { name: /^Help to sign in|^Send again/ })).toBeNull();
  });

  it('"You can: Help someone sign in" is said only to someone who is offered the buttons', () => {
    show(<People help={null} />);
    expect(screen.getByText('See names, roles and last visit')).toBeTruthy();
    expect(screen.queryByText('Help someone sign in')).toBeNull();
    cleanup();
    show(<People />);
    expect(screen.getByText('Help someone sign in')).toBeTruthy();
  });

  it('a button’s accessible name starts with the words it shows (WCAG 2.5.3)', () => {
    show(<People />);
    for (const button of within(screen.getByRole('table')).getAllByRole('button'))
      expect(button.getAttribute('aria-label')?.startsWith(button.textContent ?? '')).toBe(true);
  });

  it('a workspace that is not active: said once, and neither send is offered', () => {
    show(<People help="not_active" />);
    expect(
      screen.getByText('This workspace is not active, so “Help to sign in” and “Send again” are not available.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Help to sign in|^Send again/ })).toBeNull();
    expect(screen.queryByText('Help someone sign in')).toBeNull();
  });

  it('a paused person has no button: they are refused on sign-in until the company resumes them', () => {
    show(<People rows={[{ ...member('Karim M', 'recruiter'), paused: true }, member('Yara R', 'admin')]} />);
    expect(within(rowOf('Karim M')).queryByRole('button')).toBeNull();
    expect(within(rowOf('Yara R')).getByRole('button', { name: 'Help to sign in: Yara R' })).toBeTruthy();
  });

  it('where no email is sent, both are said to be not available, once, and neither is offered', () => {
    show(<People help="off" />);
    expect(
      screen.getByText(
        'No email is sent in this environment, so “Help to sign in” and “Send again” are not available here.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Help to sign in|^Send again/ })).toBeNull();
  });
});

describe('Scenario: States', () => {
  it('loading shows a skeleton of the table, with no name or email', () => {
    const { container } = show(<CompanyPeople state={{ loading: true }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading the people…');
    expect(container.textContent).not.toContain('@');
  });

  it('a failed load says so with "Try again", which retries', async () => {
    const onRetry = vi.fn();
    show(<CompanyPeople state={{ onRetry }} />);
    expect(screen.getByText('We could not load the people. Try again.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('a company with only its Owner shows the one row', () => {
    show(<People rows={[member('Ayesha Perera', 'owner')]} />);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(cellsOf('Ayesha Perera')[0]).toBe('APAyesha Perera');
  });
});

// AIV-P2-205: the cards beside the list, for the roles that may use them.
describe('the "Places" and "Change the owner" cards beside the list', () => {
  const places = { used: 4, places: 10, alone: true, tells: true, waiting: null };
  const owner = {
    admins: [{ id: 'yara', name: 'Yara R' }],
    waiting: null,
    unavailable: null,
    waitDays: 3,
    asked: false,
    askedFor: null,
  };
  const Page = (cards: {
    places?: typeof places | null;
    owner?: typeof owner | null;
    help?: CompanyPeopleView['help'];
  }) => <CompanyPeopleClient workspaceId={WORKSPACE} rows={people} now={NOW} help={cards.help ?? 'on'} {...cards} />;

  it('an operator Owner sees both, "Give more places" under "You can", and "Change owner" on the owner’s row', async () => {
    const { container } = show(<Page places={places} owner={owner} />);
    expect(screen.getByRole('heading', { name: 'Places' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Change the owner' })).toBeTruthy();
    expect(screen.getByText('Give more places')).toBeTruthy();
    const link = within(rowOf('^Ayesha Perera')).getByRole('link', { name: 'Change owner: Ayesha Perera' });
    expect(link.getAttribute('href')).toBe('#owner');
    expect(container.querySelector('#owner')?.textContent).toContain('Change the owner');
    // The owner can still be helped to sign in, and nobody else's row has the link.
    expect(
      within(rowOf('^Ayesha Perera')).getByRole('button', { name: 'Help to sign in: Ayesha Perera' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Change owner/ })).toHaveLength(1);
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  it('an operator Admin sees the places alone', () => {
    show(<Page places={places} />);
    expect(screen.getByRole('heading', { name: 'Places' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Change the owner' })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Change owner/ })).toBeNull();
  });

  it('Support and Sales see neither card, and "You can" does not offer more places', () => {
    show(<Page />);
    expect(screen.queryByRole('heading', { name: 'Places' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Change the owner' })).toBeNull();
    expect(screen.queryByText('Give more places')).toBeNull();
    expect(screen.queryByText(/of 10 used/)).toBeNull();
  });

  it('where no email is sent the owner’s row still leads to the card, which says why it is unavailable', () => {
    show(<Page help="off" places={null} owner={{ ...owner, unavailable: 'owner_not_told' as never }} />);
    expect(within(rowOf('^Ayesha Perera')).getByRole('link', { name: 'Change owner: Ayesha Perera' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Help to sign in/ })).toBeNull();
    expect(screen.getByText('Not available for this workspace.')).toBeTruthy();
    expect(
      screen.getByText('No email is sent from here, so the owner could not be told. The owner cannot be changed.'),
    ).toBeTruthy();
  });
});
