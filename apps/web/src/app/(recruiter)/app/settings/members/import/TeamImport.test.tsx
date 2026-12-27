// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListRow, TeamImportData } from '@/features/members/domain/teamImport.ts';
import { TeamImportClient } from './TeamImportClient.tsx';

// AIV-P2-210, AIV-P2-211: "Add many at once" (R-TeamImport.dc.html). The server actions are replaced; what they do is
// features/members/services/teamImportActions.test.ts and tests/integration/src/team-import.test.ts. Synthetic cast.
afterEach(cleanup);
type Answer = { ok: boolean; error?: string; links?: unknown; stopped?: true };
const actions = vi.hoisted(() => ({
  bringList: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  fixListRow: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  sendList: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  askForPlaces: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
const refresh = vi.hoisted(() => vi.fn());
const copy = vi.hoisted(() => vi.fn(async (_text: string) => {}));
vi.mock('@/features/members/services/teamImportActions.ts', () => actions);
vi.mock('@/features/members/services/clipboard.ts', () => ({
  absoluteUrl: (path: string) => `https://credalent.example${path}`,
  copyText: copy,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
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

const LIST = '0190d4a2-0000-7000-8000-00000000aaaa';
const idOf = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, changes: Partial<ListRow> = {}): ListRow => ({
  id: idOf(n),
  position: n,
  name: `Person ${n}`,
  email: `person${n}@example.com`,
  role: 'recruiter',
  roleText: 'Recruiter',
  groupName: '',
  problem: null,
  notSent: null,
  waiting: false,
  ...changes,
});
const list = (rows: ListRow[], changes: Partial<NonNullable<TeamImportData['list']>> = {}) => ({
  id: LIST,
  fileName: 'New recruiters January.xlsx',
  sending: false,
  sentTotal: 0,
  sentCount: 0,
  asked: false,
  rows,
  ...changes,
});
const nine = Array.from({ length: 9 }, (_, n) => row(n + 1));
const SHORT = { limit: 10, used: 4, need: 9, first: 6, short: 3 };
const page = (data: Partial<TeamImportData>, outbound: boolean) => (
  <IntlProvider {...intl}>
    <TeamImportClient list={null} places={null} {...data} outbound={outbound} />
  </IntlProvider>
);
const show = (data: Partial<TeamImportData> = {}, outbound = true) => {
  const view = render(page(data, outbound));
  return { ...view, again: (next: Partial<TeamImportData>) => view.rerender(page(next, outbound)) };
};
const noAxeViolations = async (container: Element) =>
  expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
const file = (name = 'New recruiters January.xlsx') => new File(['x'], name);
const upload = (container: Element, chosen: File) => {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  return userEvent.upload(input, chosen, { applyAccept: false });
};

describe('Bring the list', () => {
  it('says what a list is, sends the chosen file and nothing else', async () => {
    const { container } = show();
    expect(screen.getByText(/up to 500 people and 2 MB/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Add many at once' })).getByText('Bring the list')).toBeTruthy();
    await upload(container, file());
    const sent = actions.bringList.mock.calls[0]?.[0];
    expect(sent instanceof FormData && [...sent.values()]).toEqual([
      expect.objectContaining({ name: 'New recruiters January.xlsx' }),
    ]);
    expect(actions.sendList).not.toHaveBeenCalled();
    await noAxeViolations(container);
  });

  it.each([
    ['tooLarge', /too large.*Nothing was kept/],
    ['unsupported', /cannot read this file.*Nothing was kept/],
    ['noEmail', /no Email column.*Nothing was kept/],
    ['empty', /no people in it.*Nothing was kept/],
  ])('a refused file (%s) says why', async (error, words) => {
    actions.bringList.mockResolvedValueOnce({ ok: false, error } satisfies Answer);
    const { container } = show();
    await upload(container, file());
    expect((await screen.findByRole('alert')).textContent).toMatch(words);
  });

  it('a file over 2 MB says why at once and is never sent: the server would not take one much larger', async () => {
    const { container } = show();
    await upload(container, new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'list.csv'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/too large.*Nothing was kept/);
    expect(actions.bringList).not.toHaveBeenCalled();
  });

  it('a call that never arrives says so', async () => {
    actions.bringList.mockRejectedValueOnce(new Error('offline'));
    const { container } = show();
    await upload(container, file());
    expect((await screen.findByRole('alert')).textContent).toBe('That did not go through. Try again.');
  });
});

describe('Scenario: Read and check', () => {
  const twentyFour = [
    ...Array.from({ length: 21 }, (_, n) => row(n + 1)),
    row(22, { name: 'Noura', email: 'noura@example', problem: 'email' }),
    row(23, { name: 'Olivia Thompson', problem: 'member' }),
    row(24, { name: 'Faisal K', role: null, roleText: '', problem: 'no_role' }),
  ];

  it('shows "24 people found", "21 ready" and "3 to look at", ten a page', async () => {
    const { container } = show({ list: list(twentyFour) });
    for (const words of ['24 people found', '21 ready', '3 to look at']) expect(container.textContent).toContain(words);
    expect(screen.getAllByRole('row')).toHaveLength(11);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Person 11')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /To look at/ }));
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByText('Person 1')).toBeNull();
    await noAxeViolations(container);
  });

  it.each([
    ['member', 'Already in your team', 'Leave out: Faisal K', { leaveOut: true }],
    ['invited', 'Already invited', 'Leave out: Faisal K', { leaveOut: true }],
    ['twice', 'Twice in the list', 'Leave out: Faisal K', { leaveOut: true }],
    ['no_role', 'No role in the list', 'Make recruiter: Faisal K', { role: 'recruiter' }],
    ['needs_job', 'Needs a job, add them one by one', 'Leave out: Faisal K', { leaveOut: true }],
    ['group', 'No such group', 'Leave the group out: Faisal K', { groupName: '' }],
  ] as const)('%s: "%s" and its fix, saved at once', async (problem, message, name, fix) => {
    show({ list: list([row(1, { name: 'Faisal K', problem })]) });
    expect(screen.getByText(message)).toBeTruthy();
    // The name starts with the words on the button (WCAG 2.5.3).
    expect(screen.getByRole('button', { name }).textContent).toBe(name.split(':')[0]);
    await userEvent.click(screen.getByRole('button', { name }));
    expect(actions.fixListRow).toHaveBeenCalledWith({ listId: LIST, rowId: idOf(1), fix });
    // The button goes with the problem: the focus lands on the list's heading, and the change is announced.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'People in the list' }));
    expect(screen.getAllByRole('status').some((s) => s.textContent?.startsWith('Faisal K was'))).toBe(true);
  });

  it('"Correct it" keeps an email that is not complete in the dialog, then saves the whole one by keyboard', async () => {
    const { container } = show({ list: list([row(1, { name: 'Noura', email: 'noura@example', problem: 'email' })]) });
    expect(screen.getByText('The email is not complete')).toBeTruthy();
    screen.getByRole('button', { name: 'Correct it: Noura' }).focus();
    await userEvent.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Correct it: Noura' });
    const field = within(dialog).getByRole('textbox', { name: 'Work email' });
    await userEvent.click(field);
    await userEvent.keyboard('{Enter}');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(actions.fixListRow).not.toHaveBeenCalled();
    await noAxeViolations(container.ownerDocument.body);
    await userEvent.keyboard('{End}.com{Enter}');
    expect(actions.fixListRow).toHaveBeenCalledWith({
      listId: LIST,
      rowId: idOf(1),
      fix: { email: 'noura@example.com' },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('role "Owner": "No such role", and Choose a role offers admin and recruiter only', async () => {
    show({ list: list([row(1, { name: 'Rami T', role: null, roleText: 'Owner', problem: 'unknown_role' })]) });
    expect(screen.getByText('No such role')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Choose a role: Rami T' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a role: Rami T' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(actions.fixListRow).not.toHaveBeenCalled();
    within(dialog).getByRole('combobox', { name: 'Role' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Choose a role',
      'Workspace admin',
      'Recruiter',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Recruiter' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(actions.fixListRow).toHaveBeenCalledWith({ listId: LIST, rowId: idOf(1), fix: { role: 'recruiter' } });
  });

  it('a refused fix says the list has changed', async () => {
    actions.fixListRow.mockResolvedValueOnce({ ok: false, error: 'changed' } satisfies Answer);
    show({ list: list([row(1, { problem: 'member' })]) });
    await userEvent.click(screen.getByRole('button', { name: 'Leave out: Person 1' }));
    expect(screen.getByRole('alert').textContent).toMatch(/^The list has changed/);
  });
});

it('a row with no name and no email is called by its place in the list', async () => {
  const { container } = show({ list: list([...nine, row(10, { name: '', email: '', problem: 'email' })]) });
  await userEvent.click(screen.getByRole('radio', { name: /To look at/ }));
  expect(screen.getByRole('button', { name: 'Correct it: row 10' }).textContent).toBe('Correct it');
  await noAxeViolations(container);
});

/** Checks every button and link shown; how many there are. */
const named = () => {
  const controls = [...screen.queryAllByRole('button'), ...screen.queryAllByRole('link')];
  for (const control of controls)
    expect(control.getAttribute('aria-label') ?? control.textContent).toContain(control.textContent ?? '');
  return controls.length;
};

describe('every button and link', () => {
  const problems = ['email', 'member', 'invited', 'twice', 'no_role', 'needs_job', 'unknown_role', 'group'] as const;
  it.each([
    ['before a list', { list: null }, 2],
    [
      'the check, short of places',
      { list: list(problems.map((p, n) => row(n + 1, { problem: p }))), places: SHORT },
      12,
    ],
    ['the check, with places', { list: list(nine) }, 3],
    ['a send', { list: list([row(1, { waiting: true })], { sending: true, sentTotal: 1 }) }, 2],
  ])('has a name that holds its visible words (WCAG 2.5.3): %s', (_case, data, least) => {
    show(data);
    expect(named()).toBeGreaterThanOrEqual(least);
  });

  it('and so in the dialogs, and beside each link to copy', async () => {
    actions.sendList.mockResolvedValueOnce({
      ok: true,
      links: [{ email: 'person1@example.com', expiresAt: '2027-01-03T10:00:00.000Z', path: '/invite?token=t1' }],
    } satisfies Answer);
    show({ list: list([row(1), row(2, { problem: 'email' })]) }, false);
    await userEvent.click(screen.getByRole('button', { name: 'Correct it: Person 2' }));
    named();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create invitation link' }));
    named();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create invitation link' }));
    expect(screen.getByRole('button', { name: 'Copy the link for person1@example.com' }).textContent).toBe('Copy');
    named();
  });
});

describe('Scenario: Send all', () => {
  const places = { limit: 20, used: 4, need: 9, first: 9, short: 0 };

  it('previews how many people, roles and places, and sends exactly those people on confirm', async () => {
    const rows = [row(10, { problem: 'member' }), ...nine.slice(1), row(1, { role: 'admin' })];
    show({ list: list(rows), places });
    await userEvent.click(screen.getByRole('button', { name: 'Send 9 invitations' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview: add 9 people' });
    expect(
      within(within(dialog).getByRole('list', { name: 'People by role' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['1 person as Workspace admin', '8 people as Recruiter']);
    expect(dialog.textContent).toContain('13 of 20 places after this.');
    expect(actions.sendList).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 9 invitations' }));
    expect(actions.sendList).toHaveBeenCalledWith({
      listId: LIST,
      rowIds: rows.filter((r) => r.problem === null).map((r) => r.id),
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a refused send keeps the preview open and says nobody was invited', async () => {
    actions.sendList.mockResolvedValueOnce({ ok: false, error: 'places' } satisfies Answer);
    show({ list: list(nine), places });
    await userEvent.click(screen.getByRole('button', { name: 'Send 9 invitations' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 9 invitations' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/not enough places any more. Nobody was invited/);
  });

  it('shows how far the send is, asks again every two seconds, and changes nothing meanwhile', async () => {
    vi.useFakeTimers();
    try {
      const { container, again } = show({
        list: list([row(1, { waiting: true }), row(2, { problem: 'member' })], {
          sending: true,
          sentTotal: 9,
          sentCount: 8,
        }),
        places,
      });
      expect(screen.getByText('8 of 9 people invited so far')).toBeTruthy();
      expect(screen.getByRole('progressbar', { name: 'People invited' }).getAttribute('value')).toBe('8');
      expect(screen.getByRole('button', { name: 'Leave out: Person 2' })).toHaveProperty('disabled', true);
      expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
      act(() => void vi.advanceTimersByTime(2000));
      expect(refresh).toHaveBeenCalledTimes(1);
      again({ list: list([], { sentTotal: 9, sentCount: 9 }), places });
      expect(container.textContent).toContain('9 people invited.');
      act(() => void vi.advanceTimersByTime(10_000));
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says how many were invited once: not on a later visit, and not after the next action', async () => {
    const done = list([row(10, { problem: 'member' })], { sentTotal: 9, sentCount: 9 });
    const { container, again } = show({ list: { ...done, sending: true }, places });
    again({ list: done, places });
    expect(container.textContent).toContain('9 people invited.');
    await userEvent.click(screen.getByRole('button', { name: 'Leave out: Person 10' }));
    expect(container.textContent).not.toContain('9 people invited.');
    cleanup();
    expect(show({ list: done, places }).container.textContent).not.toContain('9 people invited.');
  });

  it('a list with everyone left out is back at the first step, not at Send', () => {
    show({ list: list([]) });
    const steps = within(screen.getByRole('list', { name: 'Add many at once' })).getAllByRole('listitem');
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual(['step', null, null]);
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy();
  });

  it('a send whose answer never came says that some may be invited, and reads the list again', async () => {
    actions.sendList.mockRejectedValueOnce(new Error('offline'));
    show({ list: list(nine), places });
    await userEvent.click(screen.getByRole('button', { name: 'Send 9 invitations' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 9 invitations' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(
      /some people may be invited already.*Make a new link/,
    );
    expect(refresh).toHaveBeenCalled();
  });

  it('says who was not sent and why: they are to be looked at, and can be sent again', async () => {
    const { container } = show({
      list: list(
        [row(1, { notSent: 'places' }), row(2, { notSent: 'sender' }), row(3, { notSent: 'failed' }), row(4)],
        {
          sentTotal: 9,
          sentCount: 6,
        },
      ),
      places,
    });
    for (const words of [
      '1 ready',
      '3 to look at',
      '3 people were not invited.',
      'Not sent: no place left',
      'Not sent: the sender can no longer add people',
      'Not sent: it did not go through',
    ])
      expect(container.textContent).toContain(words);
    expect(screen.getByRole('button', { name: 'Send 4 invitations' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /To look at/ }));
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });
});

describe('Scenario: Places are short', () => {
  it('"3 places short.", asks for 3 more as the one primary, and sends the first 6 in list order', async () => {
    const { container } = show({ list: list(nine), places: SHORT });
    const card = screen.getByRole('heading', { name: 'Places' }).parentElement?.parentElement;
    expect(card?.textContent).toContain('You have10');
    expect(card?.textContent).toContain('In use4');
    expect(card?.textContent).toContain('This list needs9');
    expect(screen.getByText('3 places short.')).toBeTruthy();
    expect(screen.queryByText(/4 hours/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send 9 invitations' })).toBeNull();
    await noAxeViolations(container);
    await userEvent.click(screen.getByRole('button', { name: 'Send the first 6' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send 6 invitations' }));
    expect(actions.sendList).toHaveBeenCalledWith({ listId: LIST, rowIds: nine.slice(0, 6).map((r) => r.id) });
  });

  it('Scenario: Ask for more places: once asked, it says so and offers no second ask', async () => {
    const { again } = show({ list: list(nine), places: SHORT });
    await userEvent.click(screen.getByRole('button', { name: 'Ask for 3 more places' }));
    expect(actions.askForPlaces).toHaveBeenCalledWith({ listId: LIST });
    again({ list: list(nine, { asked: true }), places: SHORT });
    expect(screen.getByText('Asked.')).toBeTruthy();
    expect(screen.getByText(/We keep this list for you\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ask for/ })).toBeNull();
    // Once the places are there, there is nothing left to keep.
    again({ list: list(nine, { asked: true }), places: { limit: 20, used: 4, need: 9, first: 9, short: 0 } });
    expect(screen.queryByText('Asked.')).toBeNull();
  });

  it('with no place free there is no first part to send; where nothing is limited there is no Places card', () => {
    const { again } = show({ list: list(nine), places: { limit: 4, used: 4, need: 9, first: 0, short: 9 } });
    expect(screen.queryByRole('heading', { name: 'Or start with some' })).toBeNull();
    again({ list: list(nine), places: null });
    expect(screen.queryByRole('heading', { name: 'Places' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send 9 invitations' })).toBeTruthy();
  });
});

describe('Where no email is sent', () => {
  it('says that links are being made and how to get a lost one, never that the rest are sent without her', () => {
    const { container } = show(
      { list: list([row(1, { waiting: true })], { sending: true, sentTotal: 9, sentCount: 8 }) },
      false,
    );
    expect(screen.getByText('8 of 9 invitation links made so far')).toBeTruthy();
    expect(container.textContent).toMatch(/sent again after 30 minutes.*“Make a new link” in Team/);
    expect(container.textContent).not.toMatch(/without you|people invited so far/);
  });

  it('when it stops half way, shows the links made and says the rest were not', async () => {
    actions.sendList.mockResolvedValueOnce({
      ok: true,
      stopped: true,
      links: [{ email: 'person1@example.com', expiresAt: '2027-01-03T10:00:00.000Z', path: '/invite?token=t1' }],
    } satisfies Answer);
    show({ list: list(nine) }, false);
    await userEvent.click(screen.getByRole('button', { name: 'Create 9 invitation links' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Create 9 invitation links' }),
    );
    expect(screen.getByRole('alert').textContent).toMatch(/^Not every link was made/);
    expect(screen.getByRole('textbox', { name: 'Invitation link for person1@example.com' })).toBeTruthy();
  });

  it('makes links, shows each once and copies one', async () => {
    actions.sendList.mockResolvedValueOnce({
      ok: true,
      links: [{ email: 'person1@example.com', expiresAt: '2027-01-03T10:00:00.000Z', path: '/invite?token=t1' }],
    } satisfies Answer);
    const { container, again } = show({ list: list([row(1)]) }, false);
    await userEvent.click(screen.getByRole('button', { name: 'Create invitation link' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create invitation link' }));
    again({ list: list([], { sentTotal: 1, sentCount: 1 }) });
    expect(screen.getByRole('textbox', { name: 'Invitation link for person1@example.com' })).toHaveProperty(
      'value',
      'https://credalent.example/invite?token=t1',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Copy the link for person1@example.com' }));
    expect(copy).toHaveBeenCalledWith('https://credalent.example/invite?token=t1');
    expect(await screen.findByText('Link copied.')).toBeTruthy();
    await noAxeViolations(container);
  });
});
