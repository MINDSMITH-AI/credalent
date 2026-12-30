// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Places } from '@/features/members/domain/members.ts';
import { AddPeopleClient } from './AddPeopleClient.tsx';

// AIV-P2-209: "Add people" (R-TeamInvite.dc.html): the form, the role cards and their lists, the preview with the
// email, and what sending answers. The server actions are replaced; what they do is
// features/members/services/addPeople.test.ts and tests/integration/src/add-people.test.ts. Synthetic cast.
afterEach(cleanup);
const send = vi.hoisted(() => vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: false, error: 'failed' })));
const preview = vi.hoisted(() =>
  vi.fn(async (_input: unknown): Promise<unknown> => ({
    subject: 'You are invited to Gulf Talent Partners on Credalent',
    html: '<p>Ayesha Perera invited you</p>',
    text: 'Ayesha Perera invited you',
  })),
);
const copy = vi.hoisted(() => vi.fn(async (_text: string) => {}));
vi.mock('@/features/members/services/memberActions.ts', () => ({ addPeople: send, previewInvitationEmail: preview }));
vi.mock('@/features/members/services/clipboard.ts', () => ({
  absoluteUrl: (path: string) => `https://credalent.example${path}`,
  copyText: copy,
}));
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
beforeEach(() => vi.clearAllMocks());

const QA_JOB = '0190d4a2-0000-7000-8000-000000000900';
const JOBS = [
  { value: QA_JOB, label: 'QA Automation Engineer' },
  { value: '0190d4a2-0000-7000-8000-000000000901', label: 'VP of Product' },
];
const GROUPS = [
  { value: 'dubai', label: 'Dubai technology', openJobs: 4, jobs: JOBS.slice(0, 1), clients: null },
  { value: 'sharjah', label: 'Sharjah', openJobs: 1, jobs: JOBS.slice(1), clients: null },
];
type Shown = Partial<React.ComponentProps<typeof AddPeopleClient>>;
const show = ({ places = { used: 4, limit: 10 } as Places | null, outbound = true, ...more }: Shown = {}) =>
  render(
    <IntlProvider {...intl}>
      <AddPeopleClient
        groups={[]}
        leads={false}
        jobs={JOBS}
        clients={null}
        places={places}
        onTeam={['omar@example.com']}
        outbound={outbound}
        {...more}
      />
    </IntlProvider>,
  );
const type = (text: string) => userEvent.type(screen.getByRole('textbox', { name: 'Work email' }), text);
const invited = (paths: (string | null)[] = [null, null], again = false) => ({
  ok: true,
  again,
  people: ['hana@example.com', 'bilal@example.com'].map((email, n) => ({
    email,
    expiresAt: '2026-12-08T10:00:00.000Z',
    path: paths[n] ?? null,
  })),
});
const noAxeViolations = async (container: Element) =>
  expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);

describe('Scenario: Two recruiters', () => {
  it('reads "6 of 10 places after this", previews the people and the email, sends on confirm, and says who was invited', async () => {
    send.mockResolvedValueOnce(invited());
    const { container } = show();
    await type('Hana@example.com, bilal@example.com');
    expect(screen.getByText('6 of 10 places after this.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'add many at once' }).getAttribute('href')).toBe(
      '/app/settings/members/import',
    );
    expect(screen.getByText('Admins and recruiters use a place.')).toBeTruthy();
    expect(container.textContent).toContain('2 people as Recruiter');
    // The page's one bottom bar (DESIGN.md "Bottom bar"): Cancel, then the send button last.
    const bar = container.querySelector<HTMLElement>('[data-page-bar]');
    expect(bar && [...bar.querySelectorAll('a, button')].map((control) => control.textContent)).toEqual([
      'Cancel',
      'Send 2 invitations',
    ]);
    expect(bar && within(bar).getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe('/app/settings/members');
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));

    const dialog = screen.getByRole('dialog', { name: 'Preview: add 2 people as Recruiter' });
    expect(
      within(within(dialog).getByRole('list', { name: 'People to add' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['hana@example.comRecruiter', 'bilal@example.comRecruiter']);
    // The email as it leaves, from the real template, in a sandboxed frame; nothing is sent until Confirm.
    const frame = await within(dialog).findByTitle(
      'Email preview: You are invited to Gulf Talent Partners on Credalent',
    );
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(dialog.textContent).toContain('Each person gets one email with their own link.');
    expect(send).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 2 invitations' }));
    const input = send.mock.calls[0]?.[0] as { requestKey: string };
    expect(input).toEqual({
      emails: ['hana@example.com', 'bilal@example.com'],
      role: 'recruiter',
      jobIds: [],
      clientIds: [],
      groupId: null,
      words: '',
      requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(preview).toHaveBeenCalledWith(input);
    expect(screen.getByRole('status').textContent).toBe('2 invitations sent.');
    expect(
      within(screen.getByRole('list', { name: 'People invited' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['hana@example.com', 'bilal@example.com']);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Team' }).getAttribute('href')).toBe('/app/settings/members');
    await noAxeViolations(container);

    // "Add more people" starts a new send, with a new key.
    send.mockResolvedValueOnce(invited());
    await userEvent.click(screen.getByRole('button', { name: 'Add more people' }));
    await type('lina@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[1]?.[0]).toMatchObject({ emails: ['lina@example.com'] });
    expect(send.mock.calls[1]?.[0]).not.toMatchObject({ requestKey: input.requestKey });
  });

  it('her words are counted and sent with the invitation', async () => {
    send.mockResolvedValueOnce(invited());
    show();
    await type('hana@example.com');
    const words = screen.getByRole('textbox', { name: 'A few words, if you like' });
    expect(words.getAttribute('maxlength')).toBe('500');
    await userEvent.type(words, 'Welcome! ');
    expect(screen.getByText('9 of 500 characters. Shown in the invitation.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'See the email' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ words: 'Welcome!' });
  });

  it('a second press on Confirm while the first is still sent sends once', async () => {
    const sent = Promise.withResolvers<unknown>();
    send.mockReturnValueOnce(sent.promise);
    show();
    await type('hana@example.com, bilal@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Send 2 invitations' });
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    sent.resolve(invited());
    expect((await screen.findByRole('status')).textContent).toContain('2 invitations sent.');
    expect(send).toHaveBeenCalledTimes(1);
  });

  // SAFETY: mutation check: removed `setRequestKey(crypto.randomUUID())` from the controller's `changed` -> this test
  // failed (the changed form was sent under the first send's key, which the server answers as a replay)
  it('a send that failed is tried again under the same key, and a changed form under a new one', async () => {
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await within(dialog).findByRole('alert');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    const key = (call: number) => (send.mock.calls[call]?.[0] as { requestKey: string } | undefined)?.requestKey;
    expect(key(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(key(1)).toBe(key(0));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await type(', bilal@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send 2 invitations' }));
    expect(send.mock.calls[2]?.[0]).toMatchObject({ emails: ['hana@example.com', 'bilal@example.com'] });
    expect(key(2)).not.toBe(key(0));
  });

  it('an email preview that cannot be loaded says so, and the people can still be sent to', async () => {
    preview.mockResolvedValueOnce(null);
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'See the email' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('We could not load the email preview. Try again.')).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Send invitation' }).disabled).toBe(false);
  });
});

describe('"What will they do?"', () => {
  it('offers four roles and never the owner; the lists follow the role, by keyboard too; no axe violation', async () => {
    const { container } = show();
    const roles = within(screen.getByRole('radiogroup', { name: 'What will they do?' })).getAllByRole('radio');
    expect(roles.map((radio) => radio.parentElement?.textContent)).toEqual([
      'Workspace adminRuns the workspace with the owner.',
      'RecruiterWorks on jobs from start to finish.',
      'Hiring ownerApproves the scoring guide for their jobs.',
      'InterviewerMeets the candidate.',
    ]);
    expect(screen.getByRole('heading', { name: 'Recruiter can' })).toBeTruthy();
    // ADR-029 point 9: a recruiter approves scoring guides and records decisions.
    expect(screen.getByText('Approve scoring guides and record decisions')).toBeTruthy();
    expect(screen.getByText('Add people', { selector: 'li' })).toBeTruthy();
    // No job choice for a role that sees every job.
    expect(screen.queryByRole('heading', { name: 'What can they see?' })).toBeNull();

    roles[1]?.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: 'Hiring owner can' })).toBeTruthy();
    expect(screen.getByText('Record the decision')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What can they see?' })).toBeTruthy();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: 'Interviewer can' })).toBeTruthy();
    await userEvent.click(roles[0] as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Workspace admin can' })).toBeTruthy();
    expect(screen.getByText('Change the plan or payments')).toBeTruthy();
    await noAxeViolations(container);
  });
});

describe('Scenario: Hiring owners need jobs and are free', () => {
  it('with no job nothing is sent and she is asked to choose; with one the page reads "Free, no place used"', async () => {
    send.mockResolvedValueOnce(invited());
    show({ places: { used: 10, limit: 10 } });
    await type('hana@example.com, bilal@example.com');
    await userEvent.click(screen.getByRole('radio', { name: /^Hiring owner/ }));
    expect(screen.getByText('Free, no place used.')).toBeTruthy();
    expect(screen.getByText('Hiring owners and interviewers are always free.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('Choose the jobs this person works on.');
    expect(send).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('checkbox', { name: 'QA Automation Engineer' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Jobs: QA Automation Engineer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 2 invitations' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ role: 'hiring_owner', jobIds: [QA_JOB], clientIds: [] });
  });

  it('a role that sees every job sends no job, even after one was ticked', async () => {
    send.mockResolvedValueOnce(invited());
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('radio', { name: /^Interviewer/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'VP of Product' }));
    await userEvent.click(screen.getByRole('radio', { name: /^Recruiter/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ role: 'recruiter', jobIds: [] });
  });
});

describe('Scenario: Not enough places', () => {
  it('9 of 10 used and 2 recruiters: the note shows and Send is unavailable; one fits', async () => {
    show({ places: { used: 9, limit: 10 } });
    await type('hana@example.com');
    expect(screen.getByText('10 of 10 places after this.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send invitation' }) as HTMLButtonElement).disabled).toBe(false);
    await type(', bilal@example.com');
    expect(screen.getByText('Not enough places.')).toBeTruthy();
    expect(screen.getByText('Remove someone, ask your workspace’s owner, or contact Credalent.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send 2 invitations' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'See the email' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('where nothing is limited the page says nothing about places', async () => {
    const { container } = show({ places: null });
    await type('hana@example.com');
    expect(container.textContent).not.toMatch(/place/i);
  });

  it('a refusal from the server (the last place went meanwhile) keeps the preview open and says nobody was invited', async () => {
    send.mockResolvedValueOnce({ ok: false, error: 'quota_reached', feature: 'core.members' });
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Not enough places. Nobody was invited. Remove someone, ask your workspace’s owner, or contact Credalent.',
    );
    expect(screen.queryByRole('status')?.textContent ?? '').not.toContain('sent');
  });
});

describe('Scenario Outline: A problem address sends nothing', () => {
  it.each([
    ['an incomplete email', 'hana@example.com, bilal@', 'bilal@: The email is not complete'],
    ['someone already a member', 'hana@example.com, Omar@example.com', 'omar@example.com: Already in your team'],
    ['the same address twice', 'hana@example.com, hana@example.com', 'hana@example.com: Written twice'],
    [
      'a 21st address',
      Array.from({ length: 21 }, (_, n) => `p${n + 1}@example.com`).join(','),
      'p21@example.com: Add at most 20 at once',
    ],
  ])('%s is named, and Send opens no preview', async (_case, typed, message) => {
    show({ places: null });
    await userEvent.click(screen.getByRole('textbox', { name: 'Work email' }));
    await userEvent.paste(typed);
    // Nothing is said while she is still typing.
    expect(screen.queryByText(message)).toBeNull();
    await userEvent.tab();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Work email' }).getAttribute('aria-invalid')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: /^Send/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('someone who joined since the page loaded is named by the server, on the field', async () => {
    send.mockResolvedValueOnce({ ok: false, error: 'onTeam', onTeam: ['hana@example.com'] });
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('hana@example.com: Already in your team')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Scenario: Email off', () => {
  it('says no email is sent, shows no email preview, and each link once to copy', async () => {
    send.mockResolvedValueOnce(invited(['/invite?token=w1.one', '/invite?token=w1.two']));
    const { container } = show({ outbound: false });
    expect(screen.queryByRole('button', { name: 'See the email' })).toBeNull();
    await type('hana@example.com, bilal@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Create 2 invitation links' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('No email is sent here: you get 2 links to send yourself, shown once.');
    expect(preview).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create 2 invitation links' }));

    expect(screen.getAllByRole('status')[0]?.textContent).toBe(
      '2 invitation links made. Each link is shown only now. Send it yourself. It works until 8 December 2026.',
    );
    const first = screen.getByRole('textbox', { name: 'Invitation link for hana@example.com' }) as HTMLInputElement;
    expect(first.value).toBe('https://credalent.example/invite?token=w1.one');
    expect(first.readOnly).toBe(true);
    expect(
      (screen.getByRole('textbox', { name: 'Invitation link for bilal@example.com' }) as HTMLInputElement).value,
    ).toBe('https://credalent.example/invite?token=w1.two');
    await userEvent.click(screen.getAllByRole('button', { name: 'Copy' })[1] as HTMLElement);
    expect(copy).toHaveBeenCalledWith('https://credalent.example/invite?token=w1.two');
    expect(await screen.findByText('Link copied.')).toBeTruthy();
    await noAxeViolations(container);
  });

  it('a send that was already made says so and shows no link again', async () => {
    send.mockResolvedValueOnce(invited([null, null], true));
    show({ outbound: false });
    await type('hana@example.com, bilal@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Create 2 invitation links' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Create 2 invitation links' }),
    );
    expect(document.body.textContent).toContain('These invitations were already made. Nothing was sent again.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('"A group" in "What can they see?" (AIV-P2-216)', () => {
  it('a recruiter is added to every job or to a group, and the preview says they will see only its work', async () => {
    const { container } = show({ groups: GROUPS });
    expect((screen.getByRole('radio', { name: 'Every job' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'A group' }));
    expect(screen.getByText('New jobs in the group appear by themselves.')).toBeTruthy();
    await userEvent.click(screen.getByRole('combobox', { name: 'Group' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Dubai technology, 4 jobs',
      'Sharjah, 1 job',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Sharjah, 1 job' }));
    await type('hana@example.com');
    await noAxeViolations(container);
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('They join Sharjah and will see only this group’s work.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ role: 'recruiter', groupId: 'sharjah' });
  });

  it('no choice of group for the other roles, and none where the company has no group', async () => {
    show({ groups: GROUPS, groupId: 'dubai' });
    // Opened from the group's own card.
    expect((screen.getByRole('radio', { name: 'A group' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: /^Workspace admin/ }));
    expect(screen.queryByRole('radio', { name: 'A group' })).toBeNull();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ role: 'admin', groupId: null });
    cleanup();
    show();
    expect(screen.queryByRole('radio', { name: 'A group' })).toBeNull();
  });

  it("a leader adds recruiters and interviewers to their own group, an interviewer to that group's jobs only", async () => {
    const { container } = show({ groups: GROUPS.slice(0, 1), leads: true, onTeam: [] });
    const roles = within(screen.getByRole('radiogroup', { name: 'What will they do?' })).getAllByRole('radio');
    expect(roles).toHaveLength(2);
    expect(screen.getByText('They join your group, Dubai technology, and see its work only.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'add many at once' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: /^Interviewer/ }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    await userEvent.click(screen.getByRole('checkbox', { name: 'QA Automation Engineer' }));
    await type('hana@example.com');
    await noAxeViolations(container);
    send.mockResolvedValueOnce(invited());
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(send.mock.calls[0]?.[0]).toMatchObject({ role: 'interviewer', jobIds: [QA_JOB], groupId: 'dubai' });
    expect(screen.getByRole('link', { name: 'Back to Groups' }).getAttribute('href')).toBe('/app/settings/groups');
  });
});

describe('AIV-P1-778: only sendable addresses count, and errors are seen', () => {
  it('F34: one good, one malformed and one repeated address count as the one invitation that can be sent', async () => {
    show();
    await type('hana@example.com, bilal@, Hana@example.com');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Send invitation' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Send [0-9]+ invitations/ })).toBeNull();
    // The others are named under the field.
    expect(document.body.textContent).toContain('bilal@');
  });

  it('F36: "See the email" with no job chosen shows the error above the job choice and focuses it', async () => {
    show();
    await type('hana@example.com');
    await userEvent.click(screen.getByRole('radio', { name: /Hiring owner/ }));
    await userEvent.click(screen.getByRole('button', { name: 'See the email' }));
    const first = screen.getByRole('checkbox', { name: 'QA Automation Engineer' });
    expect(document.activeElement).toBe(first);
    const error = screen.getByRole('alert');
    expect(error.textContent).toBe('Choose the jobs this person works on.');
    expect(error.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['with the role needing no job', null],
    ['with no job chosen either', /Hiring owner/],
  ])('F36: a refused address takes the focus, %s', async (_case, role) => {
    show();
    await type('hana@example.com, bilal@');
    if (role) await userEvent.click(screen.getByRole('radio', { name: role }));
    const email = screen.getByRole('textbox', { name: 'Work email' });
    // Leaving the field is not needed for the refusal to count: take the focus elsewhere, then try to send.
    await userEvent.click(screen.getByRole('button', { name: 'See the email' }));
    expect(document.activeElement).toBe(email);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
