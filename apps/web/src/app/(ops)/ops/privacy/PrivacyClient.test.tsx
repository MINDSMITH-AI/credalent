// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrivacyRow } from '@/features/ops/components/PrivacyQueue.tsx';
import { PrivacyClient } from './PrivacyClient.tsx';

// AIV-P5-086, AIV-P5-085: the actions of a deletion request, from the row to the server action. Synthetic ids only.
const data = vi.hoisted(() => ({ sendCorrection: vi.fn(), prepareExport: vi.fn(), closeCorrection: vi.fn() }));
vi.mock('@/features/ops/services/dataRequest.ts', () => data);
const actions = vi.hoisted(() => ({
  approveDeletion: vi.fn(),
  rerunDeletion: vi.fn(),
  closeDeletion: vi.fn(),
  markDeletion: vi.fn(),
}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/features/ops/services/markDeletion.ts', () => actions);
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

type Deletion = Extract<PrivacyRow, { kind?: never }>;
const row: Deletion = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  workspaceName: 'Meridian Talent',
  requestId: '0190d4a2-0000-7000-8000-000000000204',
  requestedAt: new Date('2027-01-01T09:00:00Z'),
  dueAt: new Date('2027-01-31T09:00:00Z'),
  daysLeft: 30,
  overdue: false,
  dueSoon: false,
  status: 'open',
  closedAs: null,
  handledBy: null,
  handledByName: null,
  ageDays: 0,
  done: 0,
  total: 1,
  completedAt: null,
  changeable: true,
  approvable: true,
  stuck: false,
};
const page = (more: Partial<Deletion> = {}) =>
  render(
    <IntlProvider {...intl}>
      <PrivacyClient rows={[{ ...row, ...more }]} />
    </IntlProvider>,
  );
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const WHO = 'Candidate · …204';

describe('Feature: Approve a candidate’s deletion request (AIV-P5-086)', () => {
  it('Scenario: Preview, then confirm: nothing is sent before Confirm, and Cancel sends nothing', async () => {
    actions.approveDeletion.mockResolvedValue('started');
    page();
    await press(`Delete my data: ${WHO}`);
    const dialog = screen.getByRole('dialog', { name: 'Delete my data: preview' });
    expect(dialog.textContent).toContain(
      'What will be deleted across the 1 workspace that holds this candidate’s data:',
    );
    expect(dialog.textContent).toContain('Not deleted yet: assistant conversations');
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.approveDeletion).not.toHaveBeenCalled();
    // By keyboard alone: focus is back on the row's button, and opens on Cancel, never on the confirmation.
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement?.textContent).toBe('Cancel');
    await userEvent.tab({ shift: true });
    await userEvent.keyboard('{Enter}');
    expect(actions.approveDeletion.mock.calls).toEqual([[row.requestId]]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it('counts the workspaces of a request that spans several', async () => {
    page({ workspaceName: null, total: 2, changeable: false });
    await press(`Delete my data: ${WHO}`);
    expect(screen.getByRole('dialog').textContent).toContain('across the 2 workspaces that hold this');
    expect(screen.getByRole('button', { name: 'Delete across 2 workspaces' })).toBeTruthy();
  });

  it('Scenario: Pressed twice: the second press while it runs sends nothing', async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    actions.approveDeletion.mockReturnValue(promise);
    page();
    await press(`Delete my data: ${WHO}`);
    await press('Delete across 1 workspace');
    await press('Starting…');
    expect(actions.approveDeletion).toHaveBeenCalledOnce();
    resolve('started');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Scenario: Partly failed: it stays open and says so, and confirming again starts the rest', async () => {
    actions.approveDeletion.mockResolvedValueOnce('partly').mockResolvedValueOnce('started');
    page({ total: 2 });
    await press(`Delete my data: ${WHO}`);
    await press('Delete across 2 workspaces');
    expect((await screen.findByRole('alert')).textContent).toContain('in some workspaces but not in all');
    await press('Delete across 2 workspaces');
    expect(actions.approveDeletion).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a failure and a request that changed meanwhile are said, with the card open', async () => {
    actions.approveDeletion.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('gone');
    page();
    await press(`Delete my data: ${WHO}`);
    await press('Delete across 1 workspace');
    expect((await screen.findByRole('alert')).textContent).toContain('That did not go through.');
    await press('Delete across 1 workspace');
    expect((await screen.findByRole('alert')).textContent).toContain('has changed since you opened it');
    // The refreshed row has no such card, so it waits until the message is read.
    expect(refresh).not.toHaveBeenCalled();
    await press('Cancel');
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('Scenario: Close a request without erasing (AIV-P5-086)', () => {
  it('needs how it ended and a reason, says it erases nothing, and sends both', async () => {
    page();
    await press(`Close request: ${WHO}`);
    const dialog = within(screen.getByRole('dialog', { name: `Close ${WHO}` }));
    expect(dialog.getByText(/Closing erases nothing/)).toBeTruthy();
    const confirm = dialog.getByRole<HTMLButtonElement>('button', { name: 'Close request' });
    await userEvent.type(dialog.getByLabelText('Reason (required)'), 'Asked us to stop');
    expect(confirm.disabled).toBe(true);
    await userEvent.click(dialog.getByRole('radio', { name: 'Withdrawn by the candidate' }));
    await userEvent.click(confirm);
    expect(actions.closeDeletion.mock.calls).toEqual([
      [{ workspaceId: row.workspaceId, requestId: row.requestId, as: 'withdrawn', reason: 'Asked us to stop' }],
    ]);
  });

  it('a closed request reads "Closed" with how it ended, under Finished, and offers nothing', () => {
    page({
      status: 'closed',
      closedAs: 'deleted_by_hand',
      completedAt: new Date('2027-01-05T09:00:00Z'),
      changeable: false,
      approvable: false,
    });
    const completed = within(screen.getByRole('region', { name: 'Finished' }));
    expect(completed.getByText('Closed · Deleted by hand').querySelector('svg')).toBeTruthy();
    expect(completed.queryByText('Done')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^(Delete my data|Close request|Change status|Run again)/ }),
    ).toBeNull();
  });
});

it('Scenario: "Done" is refused when nothing was erased: she is told what to do instead (AIV-P5-086)', async () => {
  actions.markDeletion.mockResolvedValue('not_erased');
  page();
  await press(`Change status of ${WHO}`);
  await userEvent.type(screen.getByLabelText('Reason (required)'), 'Checked');
  await press('Confirm');
  expect((await screen.findByRole('alert')).textContent).toContain('Delete the data, or close the request.');
});

it('Scenario: A stuck erasure is run again, on Confirm only (AIV-P5-085)', async () => {
  actions.rerunDeletion.mockResolvedValue('started');
  page({ status: 'in_progress', changeable: false, approvable: false, stuck: true });
  expect(screen.queryByRole('button', { name: /^Delete my data/ })).toBeNull();
  await press(`Run again: ${WHO}`);
  expect(actions.rerunDeletion).not.toHaveBeenCalled();
  await press('Run again');
  expect(actions.rerunDeletion.mock.calls).toEqual([[row.requestId]]);
});

const queue = (rows: PrivacyRow[]) =>
  render(
    <IntlProvider {...intl}>
      <PrivacyClient rows={rows} />
    </IntlProvider>,
  );

// AIV-P5-061: export and correct requests in the same queue.
describe('Feature: Export and correct requests in the queue (AIV-P5-061)', () => {
  const correction: PrivacyRow = {
    kind: 'correct',
    requestId: '0190d4a2-0000-7000-8000-000000000301',
    ending: '019',
    status: 'verified',
    requestedAt: new Date('2026-11-05T09:00:00Z'),
    dueAt: new Date('2026-12-05T09:00:00Z'),
    total: 1,
    waitingNames: [],
    ageDays: 3,
    daysLeft: 27,
    overdue: false,
    dueSoon: false,
    completedAt: null,
  };

  it('Scenario: A request waits for the identity check: named, counted, and with nothing to press', () => {
    queue([{ ...correction, kind: 'export', ending: '771', status: 'waiting', total: 2 }]);
    const cells = screen.getByRole('row', { name: /771/ }).textContent;
    for (const text of ['Export my data', 'Candidate · …771', '2 workspaces', 'Waiting for identity check'])
      expect(cells).toContain(text);
    expect(screen.queryByRole('button', { name: /^(Send to|Prepare)/ })).toBeNull();
  });

  it('Scenario: A correction goes to the workspace: the preview, then only Confirm sends it', async () => {
    data.sendCorrection.mockResolvedValue('started');
    queue([correction]);
    await press('Send to the workspaces: Candidate · …019');
    const dialog = screen.getByRole('dialog', { name: /Send to the workspaces/ });
    expect(dialog.textContent).toContain(
      'Send this correction request to the 1 workspace that holds this candidate’s data.',
    );
    expect(dialog.textContent).toContain('You will not see it.');
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    expect(data.sendCorrection).not.toHaveBeenCalled();
    await press('Send');
    expect(data.sendCorrection.mock.calls).toEqual([[correction.requestId]]);
    expect(refresh).toHaveBeenCalled();
  });

  // Review of #2108: a stuck correction could never be closed, and the operator could not see who to chase.
  it('Scenario: A correction stuck with a workspace names it, and closes only with a reason', async () => {
    data.closeCorrection.mockResolvedValue('closed');
    queue([{ ...correction, status: 'with_workspace', waitingNames: ['Northwind Talent'] }]);
    await press('Show details of Candidate · …019');
    expect(screen.getByText('Waiting on: Northwind Talent')).toBeTruthy();
    await press('Close request: Candidate · …019');
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('The candidate is not told.');
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Close request' });
    expect(confirm.disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason (required)' }), 'The workspace is suspended');
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    expect(data.closeCorrection).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(data.closeCorrection.mock.calls).toEqual([
      [{ requestId: correction.requestId, reason: 'The workspace is suspended' }],
    ]);
  });

  it('a lapsed request sits under Finished, saying it was never confirmed', async () => {
    queue([{ ...correction, status: 'lapsed', completedAt: new Date('2026-11-19T09:00:00Z') }]);
    const line = screen.getByRole('row', { name: /019/ }).textContent;
    expect(line).toContain('Not confirmed in time');
    expect(line).toContain('19 Nov');
  });

  it('an export is prepared, and a request that moved on keeps the card open and says so', async () => {
    data.prepareExport.mockResolvedValue('gone');
    queue([{ ...correction, kind: 'export', total: 2 }]);
    await press('Prepare export: Candidate · …019');
    expect(screen.getByRole('dialog').textContent).toContain('from the 2 workspaces that hold it');
    await press('Prepare export');
    expect(screen.getByRole('alert').textContent).toContain('has changed since you opened it');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('Scenario: An overdue request is flagged with an icon and the word', () => {
    queue([{ ...correction, overdue: true }]);
    const flag = within(screen.getByRole('row', { name: /019/ })).getByText('Overdue');
    expect(flag.querySelector('svg')).toBeTruthy();
  });
});
