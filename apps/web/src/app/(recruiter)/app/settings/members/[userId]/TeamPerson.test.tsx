// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersonFacts, WorkGroup } from '@/features/members/domain/person.ts';
import { TeamPersonClient } from './TeamPersonClient.tsx';

// AIV-P2-212, AIV-P2-213: one person in your team (R-TeamPerson.dc.html): the previews, the hand-over and its states. The
// server actions are replaced; what they do is tests/integration/src/team-person.test.ts. Synthetic people (personas.md).
afterEach(cleanup);
const actions = vi.hoisted(() => ({
  manage: vi.fn(async (_previous: unknown, _form: FormData): Promise<unknown> => ({
    error: null,
    done: 1,
    link: null,
  })),
  signOut: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  pause: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  choices: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  remove: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('@/features/members/services/memberActions.ts', () => ({ manageMember: actions.manage }));
vi.mock('@/features/members/services/personActions.ts', () => ({
  pausePerson: actions.pause,
  signOutPerson: actions.signOut,
  removeFromTeam: actions.remove,
  setJobChoices: actions.choices,
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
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

const olivia = (over: Partial<PersonFacts> = {}): PersonFacts => ({
  id: 'olivia',
  name: 'Olivia Thompson',
  email: 'olivia@example.com',
  label: 'Olivia Thompson',
  role: 'recruiter',
  status: 'active',
  since: new Date('2026-10-02T08:00:00Z'),
  self: false,
  jobIds: [],
  clientIds: [],
  jobs: [
    { value: 'qa', label: 'QA Automation Engineer' },
    { value: 'vp', label: 'VP of Product' },
  ],
  clients: null,
  inGroups: null,
  work: [],
  askedToOwn: false,
  lately: [],
  ...over,
});
const YARA = { value: 'yara', label: 'Yara R' };
const KARIM = { value: 'karim', label: 'Karim M' };
const WORK: WorkGroup[] = [
  {
    key: 'interview:i1',
    kind: 'interview',
    items: [
      { id: 'i1', label: 'Sara Al Qahtani, QA Automation Engineer' },
      { id: 'i2', label: 'Omar Haddad, VP of Product', held: true },
    ],
    choices: [YARA, KARIM],
  },
  {
    key: 'evidence_request:r1',
    kind: 'evidence_request',
    items: ['r1', 'r2', 'r3', 'r4'].map((id) => ({ id, label: `Candidate ${id}` })),
    choices: [YARA],
  },
];
const show = (person = olivia()) =>
  render(
    <IntlProvider {...intl}>
      <TeamPersonClient person={person} />
    </IntlProvider>,
  );
const press = (name: string, inside: HTMLElement = document.body) =>
  userEvent.click(within(inside).getByRole('button', { name }));
const dialog = (name: string) => screen.getByRole('dialog', { name });
const posted = () => actions.manage.mock.calls.map(([, form]) => [...form.entries()]);
const choose = async (label: string, option: string) => {
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('combobox', { name: label }));
  await userEvent.click(screen.getByRole('option', { name: option }));
};

/**
 * Buttons and links named by an aria-label that leaves out the words they show (WCAG 2.5.3): axe's
 * `label-content-name-mismatch` fails them in the browser suite, and finds nothing in jsdom.
 */
const misnamed = (inside: HTMLElement) =>
  [...inside.querySelectorAll('button, a')].filter(
    (control) =>
      control.hasAttribute('aria-label') &&
      control.getAttribute('role') !== 'combobox' &&
      !control.getAttribute('aria-label')?.includes(control.textContent ?? ''),
  );

describe('the page', () => {
  it('names the person, their email, since when, and their state with its icon; no axe violation', async () => {
    const { container } = show(
      olivia({
        lately: [
          {
            id: 'e2',
            action: 'evidence_request.sent',
            when: { at: new Date('2026-12-26T05:12:00Z'), day: 'yesterday' },
          },
          { id: 'e1', action: 'interview.scheduled', when: { at: new Date('2026-12-23T05:12:00Z'), day: 'earlier' } },
        ],
      }),
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Olivia Thompson');
    expect(screen.getByText('olivia@example.com · in the team since 2 October 2026')).toBeTruthy();
    expect(screen.getByText('Active').parentElement?.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Team' }).getAttribute('href')).toBe('/app/settings/members');
    expect(screen.getByText('Sent an evidence request').closest('li')?.textContent).toBe(
      'Sent an evidence requestYesterday 09:12 Gulf time',
    );
    expect(screen.getByText('Scheduled an interview').closest('li')?.textContent).toContain('23 December 2026');
    expect(misnamed(container)).toEqual([]);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('a person with no entries reads "Nothing yet."; a paused one reads "Paused", and can only be resumed', () => {
    show(olivia({ status: 'paused' }));
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /pause|resume/i }).map((b) => b.textContent)).toEqual([
      'Resume access',
    ]);
  });

  it.each([
    ['the owner', olivia({ role: 'owner' }), 'The owner is changed only by handing the workspace over.'],
    [
      'one’s own page',
      olivia({ role: 'admin', self: true }),
      'This is you. Nobody changes or removes themselves. Ask another admin.',
    ],
  ])('%s offers no change, and says why', (_who, person, why) => {
    show(person);
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('radio')).toEqual([]);
  });
});

describe('Scenario: Change a role after a preview', () => {
  it.each([
    [/^Workspace admin/, 'From Recruiter to Workspace admin. They will see every job and can add people.'],
    [
      /^Hiring owner/,
      'From Recruiter to Hiring owner. They will only see jobs they decide on. Their place becomes free.',
    ],
    [/^Interviewer/, 'From Recruiter to Interviewer. They will only see their interviews. Their place becomes free.'],
  ])('choosing %s says what changes', async (card, says) => {
    show();
    expect(screen.queryByRole('button', { name: 'Save the change' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: card }));
    expect(screen.getByRole('button', { name: 'Save the change' }).parentElement?.textContent).toContain(says);
  });

  it('nothing is sent until she confirms, by keyboard; then the role is posted', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: /^Interviewer/ }));
    screen.getByRole('button', { name: 'Save the change' }).focus();
    await userEvent.keyboard('{Enter}');
    const preview = dialog('Change what Olivia Thompson can do?');
    expect(preview.textContent).toContain(
      'They will only see their interviews. Their place becomes free. Their ChatGPT or Claude connection ends.',
    );
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(actions.manage).not.toHaveBeenCalled();
    await press('Save the change', preview);
    expect(posted()).toEqual([
      [
        ['intent', 'role'],
        ['userId', 'olivia'],
        ['role', 'interviewer'],
      ],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('a hiring owner who becomes a recruiter uses a place; with none left the preview stays open and says so', async () => {
    actions.manage.mockResolvedValueOnce({ error: 'quota_reached', feature: 'core.members', done: 0, link: null });
    show(olivia({ role: 'hiring_owner' }));
    await userEvent.click(screen.getByRole('radio', { name: /^Recruiter/ }));
    await press('Save the change');
    const preview = dialog('Change what Olivia Thompson can do?');
    expect(preview.textContent).toContain('They will use a place.');
    await press('Save the change', preview);
    expect(within(preview).getByRole('alert').textContent).toMatch(
      /^All your plan’s places are used\. Nothing was changed\./,
    );
  });
});

describe('Scenario: Change jobs', () => {
  it('a hiring owner’s job is swapped after a preview that names it; a recruiter has no such card', async () => {
    show(olivia({ role: 'hiring_owner', jobIds: ['qa'] }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'QA Automation Engineer' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'VP of Product' }));
    await press('Save jobs');
    const preview = dialog('Change the jobs of Olivia Thompson?');
    expect(preview.textContent).toContain('They will only see: VP of Product.');
    expect(actions.manage).not.toHaveBeenCalled();
    await press('Save jobs', preview);
    expect(posted()).toEqual([
      [
        ['intent', 'jobs'],
        ['userId', 'olivia'],
        ['jobIds', 'vp'],
      ],
    ]);
    cleanup();
    show();
    expect(screen.queryByRole('heading', { name: 'Their jobs' })).toBeNull();
  });
});

describe('Scenario: Pause and resume', () => {
  const PAUSE = 'Pause access for Olivia Thompson?';

  it('by keyboard: the preview says what stays, nothing is sent until she confirms, then the page says so', async () => {
    show(olivia({ work: WORK }));
    screen.getByRole('button', { name: 'Pause access' }).focus();
    await userEvent.keyboard('{Enter}');
    const preview = dialog(PAUSE);
    for (const says of [
      'Their place stays used. Their other workspaces work as before. Their ChatGPT or Claude connection stops here too.',
      'They still hold: 2 interviews. A pause hands nothing over.',
      'They are refused here from the next page they open.',
      'Resuming gives back what they could do, with the same jobs.',
    ])
      expect(preview.textContent).toContain(says);
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(misnamed(document.body)).toEqual([]);
    expect((await axe.run(preview, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    expect(actions.pause).not.toHaveBeenCalled();
    await userEvent.tab({ shift: true });
    expect(document.activeElement?.textContent).toBe('Pause access');
    await userEvent.keyboard('{Enter}');
    expect(actions.pause).toHaveBeenCalledExactlyOnceWith({ userId: 'olivia', intent: 'pause' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Olivia Thompson is paused.');
  });

  it('Escape and Cancel pause nobody; a hiring owner has no place and no connection, and their jobs are counted', async () => {
    const job = { key: 'job:qa', kind: 'job', items: [{ id: 'qa', label: 'QA Automation Engineer' }], choices: [] };
    show(olivia({ role: 'hiring_owner', work: [job as WorkGroup, ...WORK] }));
    await press('Pause access');
    expect(dialog(PAUSE).textContent).not.toMatch(/place|ChatGPT|Claude|take over/);
    expect(dialog(PAUSE).textContent).toContain('They still hold: 1 job, 2 interviews.');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await press('Pause access');
    await press('Cancel', dialog(PAUSE));
    expect(actions.pause).not.toHaveBeenCalled();
  });

  it('an admin asked to take the workspace over: the preview says that request ends', async () => {
    show(olivia({ role: 'admin', askedToOwn: true }));
    await press('Pause access');
    expect(dialog(PAUSE).textContent).toContain('The request for them to take over the workspace ends.');
  });

  it('someone paused is resumed after a preview of their own', async () => {
    show(olivia({ status: 'paused', work: WORK }));
    await press('Resume access');
    const preview = dialog('Resume access for Olivia Thompson?');
    expect(preview.textContent).toContain('They can work here again from the next page they open');
    expect(preview.textContent).not.toContain('hold');
    expect((await axe.run(preview, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await press('Resume access', preview);
    expect(actions.pause).toHaveBeenCalledExactlyOnceWith({ userId: 'olivia', intent: 'resume' });
    expect(screen.getByRole('status').textContent).toBe('Olivia Thompson can work here again.');
  });

  it.each([
    ['changed', 'Their access was already changed. Nothing was changed now. Close this to see it.', 1],
    ['undoOpen', /^This person handed the workspace over and can still undo it\./, 0],
    ['failed', 'That did not go through. Nothing was changed. Try again.', 0],
  ])('%s keeps the preview open and says why', async (error, says, refreshed) => {
    actions.pause.mockResolvedValueOnce({ ok: false, error });
    show();
    await press('Pause access');
    await press('Pause access', dialog(PAUSE));
    const alert = within(dialog(PAUSE)).getByRole('alert').textContent;
    if (typeof says === 'string') expect(alert).toBe(says);
    else expect(alert).toMatch(says);
    expect(router.refresh).toHaveBeenCalledTimes(refreshed);
  });
});

describe('Scenario: Sign out everywhere', () => {
  it('says that it ends every session in every workspace, then does it', async () => {
    show();
    await press('Sign out everywhere');
    const preview = dialog('Sign Olivia Thompson out everywhere?');
    expect(preview.textContent).toContain('This ends all their Credalent sessions, in every workspace.');
    await press('Sign out everywhere', preview);
    expect(actions.signOut).toHaveBeenCalledWith({ userId: 'olivia' });
    expect(screen.getByRole('status').textContent).toBe('Olivia Thompson is signed out everywhere.');
  });
});

describe('Scenario: Hand over and remove', () => {
  it('each kind has its "Give to"; only with everyone chosen can she confirm, and each item is sent with its person', async () => {
    show(olivia({ work: WORK }));
    await press('Remove from team');
    const preview = dialog('Remove Olivia Thompson from the team?');
    expect(preview.textContent).toContain('Sara Al Qahtani, QA Automation Engineer; Omar Haddad, VP of Product');
    expect(preview.textContent).toContain('Offered times go with it, and the scorecard starts empty');
    expect(preview.textContent).toContain(
      '1 of these was already held and still needs its scorecard. Olivia Thompson can submit it first.',
    );
    expect(preview.textContent).toContain('Answers go to the new person');
    expect(preview.textContent).toContain('Candidate r1; Candidate r2; Candidate r3 and 1 more');
    expect(preview.textContent).toContain('What they did stays in the history with their name.');
    const confirm = within(preview).getByRole('button', { name: 'Hand over and remove' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await choose('Give 2 interviews to', 'Karim M');
    expect(confirm.disabled).toBe(true);
    await choose('Give 4 open evidence requests to', 'Yara R');
    expect(confirm.disabled).toBe(false);
    expect(misnamed(preview)).toEqual([]);
    expect((await axe.run(preview, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await userEvent.click(confirm);
    expect(actions.remove).toHaveBeenCalledWith({
      userId: 'olivia',
      give: [
        { kind: 'interview', id: 'i1', to: 'karim' },
        { kind: 'interview', id: 'i2', to: 'karim' },
        ...['r1', 'r2', 'r3', 'r4'].map((id) => ({ kind: 'evidence_request', id, to: 'yara' })),
      ],
    });
    expect(router.push).toHaveBeenCalledWith('/app/settings/members');
  });

  it('Scenario: Nothing open: "Nothing to hand over.", "Keep" cancels, and confirming removes', async () => {
    show();
    await press('Remove from team');
    const preview = dialog('Remove Olivia Thompson from the team?');
    expect(preview.textContent).toContain('Nothing to hand over.');
    await press('Keep', preview);
    expect(actions.remove).not.toHaveBeenCalled();
    await press('Remove from team');
    await press('Remove from team', screen.getByRole('dialog'));
    expect(actions.remove).toHaveBeenCalledWith({ userId: 'olivia', give: [] });
  });

  it('new open work: nothing changed, what is left is listed, and the page is read again to choose', async () => {
    actions.remove.mockResolvedValueOnce({
      ok: false,
      error: 'left',
      left: [{ kind: 'evidence_request', label: 'Omar Haddad, VP of Product' }],
    });
    show();
    await press('Remove from team');
    const preview = dialog('Remove Olivia Thompson from the team?');
    await press('Remove from team', preview);
    expect(within(preview).getByRole('alert').textContent).toBe(
      'They still have open work. Nothing was changed. Choose who takes it:Evidence request: Omar Haddad, VP of Product',
    );
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ['receiver', 'Someone you chose can no longer take the work. Nothing was changed. Choose again.'],
    ['failed', 'That did not go through. Nothing was changed. Try again.'],
  ])('%s keeps the preview open and says why', async (error, says) => {
    actions.remove.mockResolvedValueOnce({ ok: false, error });
    show();
    await press('Remove from team');
    await press('Remove from team', screen.getByRole('dialog'));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe(says);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('work nobody may take says so, and cannot be confirmed', async () => {
    show(olivia({ work: [{ ...(WORK[0] as WorkGroup), choices: [] }] }));
    await press('Remove from team');
    const preview = dialog('Remove Olivia Thompson from the team?');
    expect(within(preview).getByRole('alert').textContent).toMatch(/^Nobody else can take 2 interviews/);
    expect((within(preview).getByRole('button', { name: 'Hand over and remove' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('while it is sent the button reads "Removing…" and a second press sends nothing', async () => {
    const sent = Promise.withResolvers<unknown>();
    actions.remove.mockImplementationOnce(() => sent.promise);
    show();
    await press('Remove from team');
    const preview = screen.getByRole('dialog');
    await press('Remove from team', preview);
    await press('Removing…', preview);
    expect(actions.remove).toHaveBeenCalledOnce();
    sent.resolve({ ok: true });
  });
});

const rows = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    id: `j${n}`,
    title: `Job ${n}`,
    client: n === 0 ? 'Falcon Pay' : null,
    choice: n === 0 ? ('work' as const) : ('hidden' as const),
  }));
const choice = (job: string, name: string) =>
  within(screen.getByRole('radiogroup', { name: `${job}: what they do` })).getByRole('radio', { name });

describe('Scenario: Choose what a recruiter in a group does on one job (AIV-P2-216)', () => {
  it('names the group, and saves every changed job together after a preview, by keyboard', async () => {
    const { container } = show(olivia({ inGroups: { names: ['Dubai technology'], rows: rows(3) } }));
    expect(screen.getByText('Group: Dubai technology')).toBeTruthy();
    expect((choice('Job 0', 'Works on it') as HTMLInputElement).checked).toBe(true);
    expect((choice('Job 1', 'Not on it') as HTMLInputElement).checked).toBe(true);
    const save = screen.getByRole('button', { name: 'Save jobs' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    choice('Job 0', 'Works on it').focus();
    // Every arrow press picks: nothing opens and nothing is sent until "Save jobs".
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.click(choice('Job 1', 'Works on it'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await press('Save jobs');
    const preview = dialog('Change the jobs of Olivia Thompson?');
    expect(
      within(preview)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Job 0: Can look', 'Job 1: Works on it']);
    expect(actions.choices).not.toHaveBeenCalled();
    await press('Save jobs', preview);
    expect(actions.choices).toHaveBeenCalledWith({
      userId: 'olivia',
      choices: [
        { jobId: 'j0', choice: 'look' },
        { jobId: 'j1', choice: 'work' },
      ],
    });
  });

  it('10 jobs a page, and a pick on one page is still saved from another', async () => {
    show(olivia({ inGroups: { names: ['Dubai technology', 'Sharjah'], rows: rows(12) } }));
    expect(screen.getByText('Groups: Dubai technology, Sharjah')).toBeTruthy();
    expect(screen.getAllByRole('radiogroup', { name: /what they do$/ })).toHaveLength(10);
    await userEvent.click(choice('Job 1', 'Can look'));
    await press('Next page');
    expect(screen.getAllByRole('radiogroup', { name: /what they do$/ })).toHaveLength(2);
    await press('Save jobs');
    expect(dialog('Change the jobs of Olivia Thompson?').textContent).toContain('Job 1: Can look');
  });

  it('a recruiter in no group has no such card: the choice would do nothing', () => {
    show();
    expect(screen.queryByRole('heading', { name: 'Their jobs' })).toBeNull();
  });
});
