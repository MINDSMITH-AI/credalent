// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GroupsData } from '@/features/members/domain/groups.ts';
import { GroupsClient } from './GroupsClient.tsx';
import GroupsError from './error.tsx';
import GroupsLoading from './loading.tsx';

// AIV-P2-216: "Groups" (R-Groups.dc.html): the cards, the forms, and who will see what before anything is saved. The
// server actions are replaced; what they do is tests/integration/src/groups-page.test.ts. Synthetic cast (personas.md).
afterEach(cleanup);
const actions = vi.hoisted(() => ({
  makeGroup: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  changeGroup: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  deleteGroup: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
  addToGroup: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
vi.mock('@/features/members/services/groupActions.ts', () => actions);
vi.mock('@/features/status-page/hooks/withReportedError.tsx', () => ({
  withReportedError: (_area: string, Component: unknown) => Component,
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

const who = (value: string, label: string) => ({ value, label });
const [OMAR, YARA, KARIM, HUDA] = [
  who('omar', 'Omar Agency'),
  who('yara', 'Yara R'),
  who('karim', 'Karim M'),
  who('huda', 'Huda Client'),
];
const [FALCON, DUNE] = [who('falcon', 'Falcon Pay'), who('dune', 'Dune Logistics')];
const JOBS = ['QA Automation Engineer', 'VP of Product', 'Data Analyst', 'Site Lead'];
const data = (over: Partial<GroupsData> = {}): GroupsData => ({
  manages: true,
  agency: true,
  groups: [{ id: 'bank', name: 'Banking', leader: YARA, people: [YARA, OMAR], targets: [FALCON], jobs: JOBS }],
  people: [
    { ...OMAR, role: 'admin', groups: 1 },
    { ...YARA, role: 'recruiter', groups: 1 },
    { ...KARIM, role: 'recruiter', groups: 0 },
    { ...HUDA, role: 'hiring_owner', groups: 0 },
  ],
  free: [DUNE],
  ...over,
});
const show = (over: Partial<GroupsData> = {}) =>
  render(
    <IntlProvider {...intl}>
      <GroupsClient data={data(over)} />
    </IntlProvider>,
  );
const press = (name: string, inside: HTMLElement = document.body) =>
  userEvent.click(within(inside).getByRole('button', { name }));
const pick = async (field: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(screen.getByRole('option', { name: option }));
};
const effects = (dialog: HTMLElement) =>
  within(within(dialog).getByRole('list', { name: 'Who will see what' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
const noAxeViolations = async (container: Element) =>
  expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);

describe('the cards', () => {
  it('name the group, its leader, people, clients and open jobs, with the three tabs', async () => {
    const { container } = show();
    const card = within(screen.getByRole('list', { name: 'Groups' })).getAllByRole('listitem')[0] as HTMLElement;
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('Banking');
    expect(card.textContent).toContain('Led by Yara R');
    expect(card.textContent).toContain('2 people');
    expect(card.textContent).toContain('Yara R, Omar Agency');
    expect(within(card).getByRole('list', { name: 'Clients' }).textContent).toBe('Falcon Pay');
    expect(card.textContent).toContain('4 open jobs. QA Automation Engineer, VP of Product and 2 more');
    expect(screen.getByRole('link', { name: 'Groups' }).getAttribute('aria-current')).toBe('page');
    for (const note of ['They see their own work', 'The leader can add people', 'One candidate, one record'])
      expect(screen.getByRole('heading', { name: note })).toBeTruthy();
    await noAxeViolations(container);
  });

  it('a leader adds people and changes nothing else: no "New group", no "Edit", no team list', () => {
    show({ manages: false, free: [] });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Add someone']);
    expect(screen.queryByRole('link', { name: 'People' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
  });
});

describe('Scenario: A group is made with no job (F68)', () => {
  it('says there are no jobs yet, not that every job is in a group', async () => {
    show({ agency: false, free: [], groups: [], noTargets: true });
    await userEvent.click(screen.getAllByRole('button', { name: 'New group' })[0] as HTMLElement);
    expect(screen.getByText('There are no jobs yet.')).toBeTruthy();
    expect(screen.queryByText('Every open job is in a group already.')).toBeNull();
  });
});

describe('Scenario: An admin makes a group', () => {
  it('by keyboard: the name, the leader and a client, then a preview naming who will see what, then Confirm', async () => {
    const { container } = show();
    screen.getByRole('button', { name: 'New group' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
    // The page's own "New group" is gone while the form has the one primary button.
    expect(screen.queryByRole('button', { name: 'New group' })).toBeNull();
    await userEvent.keyboard('Logistics{Enter}');
    expect(screen.getByText('Choose who leads it.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await pick('Who leads it?', 'Karim M');
    // Falcon Pay is in a group already, so it is not offered.
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    screen.getByRole('checkbox', { name: 'Dune Logistics' }).focus();
    await userEvent.keyboard(' ');
    await noAxeViolations(container);
    await press('Make the group');
    const dialog = screen.getByRole('dialog', { name: 'Make the group Logistics?' });
    expect(effects(dialog)).toEqual(['Karim M sees every job now, and will then see only this group’s work.']);
    expect(dialog.textContent).toContain('The group will also see the jobs of: Dune Logistics.');
    expect(actions.makeGroup).not.toHaveBeenCalled();
    await press('Make the group', dialog);
    expect(actions.makeGroup).toHaveBeenCalledWith({ name: 'Logistics', leaderId: 'karim', targets: ['dune'] });
    expect(screen.getByText('Saved.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Groups' })));
  });

  it('a refusal keeps the preview open and says why; a hiring owner is never offered as the leader', async () => {
    actions.makeGroup.mockResolvedValueOnce({ ok: false, error: 'nameTaken' });
    show();
    await press('New group');
    await userEvent.click(screen.getByRole('combobox', { name: 'Who leads it?' }));
    expect(screen.queryByRole('option', { name: 'Huda Client' })).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: 'Omar Agency' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Banking');
    await press('Make the group');
    const dialog = screen.getByRole('dialog');
    expect(effects(dialog)).toEqual(['Omar Agency still sees everything, as an owner or admin does.']);
    expect(dialog.textContent).toContain('Recruiters in it will see no job until you add some.');
    await press('Make the group', dialog);
    expect(within(dialog).getByText('Another group has this name. Nothing was changed.')).toBeTruthy();
  });

  it('an in-house team chooses jobs', async () => {
    show({ agency: false, free: [who('qa', 'QA Automation Engineer')], groups: [] });
    await press('New group');
    expect(screen.getByRole('group', { name: 'Which jobs?' })).toBeTruthy();
  });
});

describe('Scenario: The effect is said first', () => {
  it('a recruiter in no group will then see only this group’s work', async () => {
    show();
    await press('Add someone to Banking');
    expect(screen.getByRole('link', { name: 'Invite someone new' }).getAttribute('href')).toBe(
      '/app/settings/members/new?group=bank',
    );
    await pick('Someone on your team', 'Karim M, Recruiter');
    await press('Add to the group');
    const dialog = screen.getByRole('dialog', { name: 'Add someone to Banking?' });
    expect(effects(dialog)).toEqual(['Karim M sees every job now, and will then see only this group’s work.']);
    await press('Add to the group', dialog);
    expect(actions.addToGroup).toHaveBeenCalledWith({ groupId: 'bank', userId: 'karim' });
  });

  it('one taken out of their last group, or whose group is deleted, will see every job', async () => {
    const people = [YARA, KARIM];
    show({
      groups: [{ id: 'bank', name: 'Banking', leader: YARA, people, targets: [FALCON], jobs: [] }],
      people: data().people.map((p) => ({ ...p, groups: 1 })),
    });
    await press('Edit Banking');
    // The leader stays until another is chosen.
    expect((screen.getByRole('checkbox', { name: 'Yara R' }) as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Karim M' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Falcon Pay' }));
    await press('Save group');
    const dialog = screen.getByRole('dialog', { name: 'Save the changes to Banking?' });
    expect(effects(dialog)).toEqual(['Karim M will be in no group, and will then see every job.']);
    expect(dialog.textContent).toContain('The group will no longer see the jobs of: Falcon Pay.');
    await press('Cancel', dialog);
    expect(actions.changeGroup).not.toHaveBeenCalled();

    await press('Delete group');
    const gone = screen.getByRole('dialog', { name: 'Delete Banking?' });
    expect(effects(gone)).toHaveLength(2);
    expect(gone.textContent).toContain('Open invitations into this group stop working.');
    await press('Delete group', gone);
    expect(actions.deleteGroup).toHaveBeenCalledWith({ groupId: 'bank' });
  });

  it('only what changed is sent, and saving nothing closes the form', async () => {
    show();
    await press('Edit Banking');
    await press('Save group');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    await press('Edit Banking');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' clients');
    await press('Save group');
    await press('Save group', screen.getByRole('dialog'));
    expect(actions.changeGroup).toHaveBeenCalledWith({
      groupId: 'bank',
      name: 'Banking clients',
      removePeople: [],
      addTargets: [],
      removeTargets: [],
    });
  });
});

describe('an open form and a group that changes', () => {
  // SAFETY: mutation check: compared the draft with the group as it is now -> this test failed (Karim was taken out)
  it('someone a colleague added since the form opened is not taken out by its save', async () => {
    const { rerender } = show();
    await press('Edit Banking');
    const [bank] = data().groups;
    if (!bank) throw new Error('no group');
    rerender(
      <IntlProvider {...intl}>
        <GroupsClient data={data({ groups: [{ ...bank, people: [...bank.people, KARIM] }] })} />
      </IntlProvider>,
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' clients');
    await press('Save group');
    await press('Save group', screen.getByRole('dialog'));
    expect(actions.changeGroup.mock.calls[0]?.[0]).toMatchObject({ name: 'Banking clients', removePeople: [] });
  });

  it('deleting names everyone in it now, someone added since the form opened too', async () => {
    const { rerender } = show();
    await press('Edit Banking');
    const groups = data().groups.map((g) => ({ ...g, people: [...g.people, KARIM] }));
    rerender(
      <IntlProvider {...intl}>
        <GroupsClient data={data({ groups })} />
      </IntlProvider>,
    );
    await press('Delete group');
    expect(effects(screen.getByRole('dialog')).join()).toContain('Karim M');
  });

  it('a leader whose role no longer leads is chosen anew; closing the form keeps the focus on the groups', async () => {
    show({ people: data().people.map((p) => (p.value === 'yara' ? { ...p, role: 'hiring_owner' } : p)) });
    await press('Edit Banking');
    await press('Save group');
    expect(screen.getByText('Choose who leads it.')).toBeTruthy();
    await press('Cancel');
    expect(document.activeElement).toBe(document.getElementById('groups'));
  });
});

describe('Scenario: Empty, loading, failed', () => {
  it('no group: the line, and "New group" once', async () => {
    const { container } = show({ groups: [] });
    expect(screen.getByRole('heading', { name: 'No groups yet.' })).toBeTruthy();
    expect(screen.getByText('Everyone sees what their role allows.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New group' })).toHaveLength(1);
    await noAxeViolations(container);
  });

  it('loading is announced, and a failed load offers "Try again"', async () => {
    render(<IntlProvider {...intl}>{await GroupsLoading()}</IntlProvider>);
    expect(screen.getByText('Loading the groups…')).toBeTruthy();
    cleanup();
    const retry = vi.fn();
    const Failed = GroupsError as unknown as (props: { retry: () => void }) => React.ReactNode;
    render(
      <IntlProvider {...intl}>
        <Failed retry={retry} />
      </IntlProvider>,
    );
    await press('Try again');
    expect(retry).toHaveBeenCalled();
  });
});
