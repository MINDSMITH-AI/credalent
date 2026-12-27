// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamClient } from '@/app/(recruiter)/app/settings/members/(list)/TeamClient.tsx';
import type { ManageState, MemberRow } from '../domain/members.ts';
import { MembersTable } from './MembersTable.tsx';

// AIV-P2-208: the team list as R-Team draws it, with its filters, pages, states and its invitations' "Send again" and
// "Take back". Synthetic cast only (personas.md); 10:00 Gulf time on 26 Dec.
afterEach(cleanup);
// The server action is replaced: what it does is memberActions.test.ts and tests/integration/src/team-list.test.ts.
const manage = vi.hoisted(() => ({
  member: vi.fn(async (previous: { done: number }, _form: FormData): Promise<unknown> => previous),
}));
vi.mock('../services/memberActions.ts', () => ({ manageMember: manage.member }));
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
const done = (over: Partial<ManageState> = {}) =>
  manage.member.mockImplementation(async (previous) => ({ error: null, done: previous.done + 1, link: null, ...over }));
beforeEach(() => {
  manage.member.mockReset();
  done();
});

const at = (iso: string, day: 'today' | 'yesterday' | 'earlier') => ({ at: new Date(iso), day });
const person = (name: string, role: MemberRow['role'], over: Partial<MemberRow> = {}): MemberRow => ({
  id: name,
  kind: 'member',
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  label: name,
  role,
  jobIds: [],
  clientIds: [],
  access: [],
  status: 'active',
  self: false,
  lastActive: null,
  invited: null,
  ...over,
});
const invitation = (email: string, role: MemberRow['role'], over: Partial<MemberRow> = {}): MemberRow =>
  person(email, role, {
    kind: 'invitation',
    name: null,
    email,
    label: `${email[0]}***@example.com`,
    status: 'invited',
    invited: { byYou: true, by: 'Ayesha Perera', at: at('2026-12-26T05:05:00Z', 'today') },
    ...over,
  });

const HANA = invitation('hana@example.com', 'recruiter');
const SOFIA = invitation('sofia@example.com', 'interviewer', {
  status: 'expired',
  access: ['QA Automation Engineer'],
  invited: { byYou: false, by: 'Yara R', at: at('2026-12-10T05:05:00Z', 'earlier') },
});
// "Meridian Talent has 8 members and 2 invitations."
const TEAM: MemberRow[] = [
  person('Ayesha Perera', 'owner', { self: true, lastActive: at('2026-12-26T05:58:00Z', 'today') }),
  person('Yara R', 'admin', { lastActive: at('2026-12-25T13:05:00Z', 'yesterday') }),
  person('Olivia Thompson', 'recruiter', { lastActive: at('2026-12-20T05:00:00Z', 'earlier') }),
  person('Karim M', 'recruiter'),
  person('Maya Haddad', 'hiring_owner', {
    access: ['QA Automation Engineer', 'VP of Product', 'Dune Logistics'],
    jobIds: ['j1', 'j2'],
    clientIds: ['c1'],
  }),
  person('Jonas S', 'hiring_owner', { access: ['VP of Product'] }),
  person('Dana A', 'interviewer', { access: ['QA Automation Engineer'] }),
  person('Bilal T', 'interviewer'),
  HANA,
  SOFIA,
];

const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const Team = ({ rows = TEAM, emails = true }: { rows?: MemberRow[]; emails?: boolean }) => (
  <TeamClient rows={rows} jobs={[]} clients={null} emails={emails} places={{ used: 4, limit: 10 }} />
);
const rowOf = (text: string) => screen.getByText(text).closest('tr') as HTMLElement;
const cellsOf = (text: string) =>
  within(rowOf(text))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const buttonsOf = (text: string) =>
  within(rowOf(text))
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label'));
const shown = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[1]?.textContent);
const posted = () => manage.member.mock.calls.map(([, form]) => Object.fromEntries(form));

describe('Scenario: The team list', () => {
  it('shows 10 rows with role, what they see and last active, the places above, and her own row reads "(you)"', () => {
    show(<Team />);
    expect(screen.getByText('4 of 10 places used')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Person',
      'Role',
      'Sees',
      'Last active',
      'Actions',
    ]);
    expect(shown()).toHaveLength(10);
    expect(cellsOf('Ayesha Perera (you)').slice(0, 4)).toEqual([
      'APAyesha Perera (you)ayesha.perera@example.com',
      'Owner',
      'All jobs',
      'Today 09:58 Gulf time',
    ]);
    expect(cellsOf('Yara R').slice(1, 4)).toEqual(['Workspace admin', 'All jobs', 'Yesterday 17:05 Gulf time']);
    expect(cellsOf('Olivia Thompson').slice(1, 4)).toEqual(['Recruiter', 'All jobs', '20 December 2026']);
    // AIV-P1-760: the page is this one list, so only its rows scroll (DataTable `fill`).
    expect(document.querySelectorAll('[data-fill]')).toHaveLength(1);
  });

  // One line a cell (AGENTS.md 4): the first title and how many more, never a list.
  it('says what a hiring owner and an interviewer see in one line, and "Not yet" for someone never here', () => {
    show(<Team />);
    expect(cellsOf('Maya Haddad').slice(1, 4)).toEqual(['Hiring owner', 'QA Automation Engineer +2', 'Not yet']);
    expect(cellsOf('Jonas S')[2]).toBe('VP of Product');
    expect(cellsOf('Dana A').slice(1, 3)).toEqual(['Interviewer', 'QA Automation Engineer']);
    expect(cellsOf('Bilal T')[2]).toBe('No jobs yet');
  });

  it('choosing "Hiring owners" shows only hiring owners, by keyboard, with the counts on the filters', async () => {
    show(<Team />);
    const filters = screen.getByRole('radiogroup', { name: 'Show' });
    expect(
      within(filters)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['All 10', 'Owner and admins 2', 'Recruiters 2', 'Hiring owners 2', 'Interviewers 2', 'Invited 2']);
    within(filters).getByRole('radio', { name: /^All/ }).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect((within(filters).getByRole('radio', { name: /^Hiring owners/ }) as HTMLInputElement).checked).toBe(true);
    expect(shown()).toEqual(['Hiring owner', 'Hiring owner']);
    // An invited recruiter is under "Invited", not "Recruiters".
    await userEvent.click(within(filters).getByRole('radio', { name: /^Recruiters/ }));
    expect(screen.queryByText('hana@example.com')).toBeNull();
    await userEvent.click(within(filters).getByRole('radio', { name: /^Invited/ }));
    expect(shown()).toEqual(['Recruiter', 'Interviewer']);
  });

  it('shows 10 rows a page with the shared pager, and a filter starts again at its first page', async () => {
    const more = Array.from({ length: 4 }, (_, i) => person(`Recruiter ${i + 1}`, 'recruiter'));
    show(<Team rows={[...TEAM, ...more]} />);
    expect(shown()).toHaveLength(10);
    expect(screen.getByText('1–10 of 14')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(shown()).toHaveLength(4);
    expect(screen.getByText('11–14 of 14')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /^Recruiters/ }));
    expect(screen.getByText('1–6 of 6')).toBeTruthy();
  });

  it('has no axe violation', async () => {
    const { container } = show(<Team />);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});

describe('a member’s row keeps its changes until the person page (AIV-P2-212)', () => {
  // AIV-P2-206 (ADR-029 point 10): the owner changes only by a hand-over; the server refuses the rest whatever the page shows.
  it('the owner’s row offers no role change and no removal', () => {
    show(<Team />);
    expect(within(rowOf('Ayesha Perera (you)')).queryAllByRole('button')).toEqual([]);
  });

  it('names each icon button for the person: role, jobs for job-scoped roles, remove', () => {
    show(<Team />);
    expect(buttonsOf('Yara R')).toEqual(['Change the role of Yara R', 'Remove Yara R']);
    expect(buttonsOf('Maya Haddad')).toEqual([
      'Change the role of Maya Haddad',
      'Edit jobs for Maya Haddad',
      'Remove Maya Haddad',
    ]);
  });

  it('the role dialog posts the change, and the remove dialog asks first', async () => {
    show(<Team />);
    await userEvent.click(screen.getByRole('button', { name: 'Change the role of Maya Haddad' }));
    const role = screen.getByRole('dialog', { name: 'Change the role of Maya Haddad' });
    expect(within(role).getByLabelText('Role for Maya Haddad')).toBeTruthy();
    await userEvent.click(within(role).getByRole('button', { name: 'Change role' }));
    await waitFor(() => expect(posted()).toEqual([{ intent: 'role', userId: 'Maya Haddad', role: 'hiring_owner' }]));
    // Its own change succeeded, so it closed.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Remove Maya Haddad' }));
    expect(screen.getByRole('dialog', { name: 'Remove Maya Haddad?' })).toBeTruthy();
    expect(posted()).toHaveLength(1);
  });

  it('a refused change keeps its dialog open with the reason', async () => {
    manage.member.mockImplementation(async (previous) => ({ error: 'lastAdmin', done: previous.done, link: null }));
    show(<Team />);
    await userEvent.click(screen.getByRole('button', { name: 'Change the role of Yara R' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change role' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the role of Yara R' });
    expect(await within(dialog).findByRole('alert')).toHaveProperty(
      'textContent',
      'A workspace needs at least one admin.',
    );
  });
});

describe('Scenario: Invitations', () => {
  it('an invited row says who invited them and when; an ended link says "Link ended" with its icon', () => {
    show(<Team />);
    expect(cellsOf('hana@example.com').slice(0, 4)).toEqual([
      'Hhana@example.comInvited by you',
      'Recruiter',
      'All jobs',
      'Invited today 09:05 Gulf time',
    ]);
    expect(cellsOf('sofia@example.com').slice(0, 4)).toEqual([
      'Ssofia@example.comInvited by Yara R',
      'Interviewer',
      'QA Automation Engineer',
      'Link ended',
    ]);
    expect(within(rowOf('sofia@example.com')).getByText('Link ended').parentElement?.querySelector('svg')).toBeTruthy();
    expect(buttonsOf('sofia@example.com')).toEqual([
      'Send the invitation to s***@example.com again',
      'Take back the invitation to s***@example.com',
    ]);
  });

  it('"Send again" for an ended link sends it at once and says so, for an emailed invitation too', async () => {
    show(<Team />);
    await userEvent.click(screen.getByRole('button', { name: 'Send the invitation to s***@example.com again' }));
    await waitFor(() => expect(posted()).toEqual([{ intent: 'reissue', invitationId: 'sofia@example.com' }]));
    // The status is mounted empty and filled when the action answers.
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'A new invitation was sent to s***@example.com. The old link no longer works.',
      ),
    );
  });

  it('where no email is sent, the button reads "Make a new link" and the link is shown once to copy', async () => {
    done({ link: { email: 'sofia@example.com', expiresAt: '2027-01-02T06:00:00.000Z', path: '/invite?token=t1' } });
    show(<Team emails={false} />);
    expect(buttonsOf('sofia@example.com')[0]).toBe('Make a new link for s***@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Make a new link for s***@example.com' }));
    expect(((await screen.findByLabelText('Invitation link')) as HTMLInputElement).value).toMatch(
      /\/invite\?token=t1$/,
    );
    expect(screen.queryByText(/A new invitation was sent/)).toBeNull();
  });

  it('a refused "Send again" says nothing was sent', async () => {
    manage.member.mockImplementation(async (previous) => ({ error: 'failed', done: previous.done, link: null }));
    show(<Team />);
    await userEvent.click(screen.getByRole('button', { name: 'Send the invitation to h***@example.com again' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That change did not go through. Try again.');
    expect(screen.queryByText(/A new invitation was sent/)).toBeNull();
  });

  // AGENTS.md 1.5: nothing changes until the person confirms.
  it('"Take back" asks first, by keyboard; Cancel sends nothing, Confirm takes it back and says so', async () => {
    show(<Team />);
    screen.getByRole('button', { name: 'Take back the invitation to h***@example.com' }).focus();
    await userEvent.keyboard('{Enter}');
    const card = screen.getByRole('dialog', { name: 'Take back the invitation to h***@example.com?' });
    expect(within(card).getByText('The link stops working at once. You can invite them again.')).toBeTruthy();
    // Focus starts on Cancel, never on Confirm.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Take back the invitation to h***@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Take back' }));
    await waitFor(() => expect(posted()).toEqual([{ intent: 'revoke', invitationId: 'hana@example.com' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('status').textContent).toBe('The invitation to h***@example.com was taken back.');
  });

  it('a refused "Take back" keeps the card open and says nothing was changed', async () => {
    manage.member.mockImplementation(async (previous) => ({ error: 'failed', done: previous.done, link: null }));
    show(<Team />);
    await userEvent.click(screen.getByRole('button', { name: 'Take back the invitation to h***@example.com' }));
    await userEvent.click(screen.getByRole('button', { name: 'Take back' }));
    const card = screen.getByRole('dialog', { name: 'Take back the invitation to h***@example.com?' });
    expect(await within(card).findByText('That change did not go through. Try again.')).toBeTruthy();
  });
});

describe('Scenario: States', () => {
  it('only the owner in the workspace: the one row', () => {
    show(<Team rows={TEAM.slice(0, 1)} />);
    expect(shown()).toEqual(['Owner']);
    expect(screen.getByText('1–1 of 1')).toBeTruthy();
  });

  it('nobody under a filter says so', async () => {
    show(<Team rows={TEAM.slice(0, 1)} />);
    await userEvent.click(screen.getByRole('radio', { name: /^Invited/ }));
    expect(screen.getByText('Nobody is waiting to join.')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /^Recruiters/ }));
    expect(screen.getByText('Nobody here yet.')).toBeTruthy();
  });

  it('loading: a skeleton of the table, with no filter and no name', () => {
    show(<MembersTable state={{ loading: true }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading the team…');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('failed: an error with "Try again"', async () => {
    const onRetry = vi.fn();
    show(<MembersTable state={{ onRetry }} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the team. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
