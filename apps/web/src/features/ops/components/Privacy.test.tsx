// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DeletionStatusView } from '../domain/privacy.ts';
import { DeletionStatusChange } from './DeletionStatusChange.tsx';
import { ParkedEvents } from './ParkedEvents.tsx';
import { PrivacyQueue, type PrivacyRow } from './PrivacyQueue.tsx';

// AIV-P1-404, AIV-P1-425: the deletion request queue and the parked events list. Synthetic: Northwind Talent.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const request: PrivacyRow = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  workspaceName: 'Northwind Talent',
  requestId: '0190d4a2-0000-7000-8000-000000000204',
  requestedAt: new Date('2027-01-01T09:00:00Z'),
  dueAt: new Date('2027-01-31T09:00:00Z'),
  daysLeft: 30,
  overdue: false,
  status: 'open',
  handledBy: null,
  handledByName: null,
  ageDays: 0,
  done: 0,
  total: 1,
  dueSoon: false,
  completedAt: null,
  closedAs: null,
  changeable: true,
  approvable: true,
  stuck: false,
};

const queue = (rows: PrivacyRow[]) =>
  render(
    <IntlProvider {...intl}>
      <PrivacyQueue rows={rows} renderAction={(_row, name) => <button type="button">Change {name}</button>} />
    </IntlProvider>,
  );

const completedOn = (requestId: string, day: number) => ({
  ...request,
  requestId,
  status: 'done' as const,
  completedAt: new Date(Date.UTC(2026, 11, day, 9)),
});

describe('the deletion request queue', () => {
  it('shows the request, workspace, age and status, by opaque id and three characters only', async () => {
    queue([request]);
    const row = screen.getAllByRole('row')[1] as HTMLElement;
    expect(row.textContent).toContain('Candidate · …204');
    expect(row.textContent).toContain('Northwind Talent');
    expect(row.textContent).toContain('0 days');
    expect(row.textContent).toContain('Due in 30 days');
    expect(within(row).getByText('Open')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show details of Candidate · …204' }));
    const table = screen.getByRole('table');
    expect(table.textContent).toContain(request.requestId);
    expect(table.textContent).toContain('1 January 2027');
    expect(table.textContent).toContain('Due 31 January 2027');
    expect(table.textContent).not.toContain('@');
  });

  it('an overdue request has the word "Overdue" beside an icon', () => {
    queue([{ ...request, daysLeft: 0, overdue: true }]);
    expect(screen.getByText('Overdue').querySelector('svg')).toBeTruthy();
  });

  it('a request in several workspaces reads its progress, "Due soon" with an icon, and has no status to change', () => {
    queue([
      {
        ...request,
        workspaceName: null,
        total: 2,
        done: 1,
        ageDays: 26,
        dueSoon: true,
        changeable: false,
        approvable: false,
      },
    ]);
    const row = screen.getAllByRole('row')[1] as HTMLElement;
    expect(row.textContent).toContain('1 of 2 workspaces');
    expect(row.textContent).toContain('26 days');
    expect(within(row).getByText('Due soon').querySelector('svg')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Change/ })).toBeNull();
  });

  it('lists completed requests under "Completed" with their completion date', () => {
    queue([
      request,
      {
        ...request,
        requestId: '0190d4a2-0000-7000-8000-000000000771',
        status: 'done',
        done: 1,
        completedAt: new Date('2026-12-15T09:00:00Z'),
      },
    ]);
    const completed = screen.getByRole('region', { name: 'Completed' });
    expect(completed.textContent).toContain('Candidate · …771');
    expect(completed.textContent).toContain('15 December 2026');
    expect(completed.textContent).not.toContain('…204');
  });

  it('lists the newest completed first', () => {
    queue([completedOn('request-111', 1), completedOn('request-222', 20), completedOn('request-333', 10)]);
    const table = within(screen.getByRole('region', { name: 'Completed' }));
    const endings = table.getAllByRole('row').map((r) => /…(\d{3})/.exec(r.textContent ?? '')?.[1]);
    expect(endings.slice(1)).toEqual(['222', '333', '111']);
  });

  it('pages a list 10 rows at a time', async () => {
    queue(Array.from({ length: 11 }, (_, n) => ({ ...request, requestId: `request-${100 + n}` })));
    expect(screen.getAllByRole('row')).toHaveLength(11);
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('says so when there are none', () => {
    queue([]);
    expect(screen.getByText('No deletion requests. Requests appear here when a candidate asks.')).toBeTruthy();
  });
});

it.each([
  ['erasing', 'still being erased'],
  ['not_erased', 'Delete the data, or close the request'],
] as const)('a refused "Done" says why: %s', (refused, says) => {
  const view = {
    open: true,
    onOpenChange: () => {},
    refused,
    status: 'done',
    onStatusChange: () => {},
    reason: 'Checked',
    onReasonChange: () => {},
    canConfirm: true,
    onConfirm: async () => false as const,
  } satisfies DeletionStatusView;
  render(
    <IntlProvider {...intl}>
      <DeletionStatusChange request="Candidate · …204" view={view} />
    </IntlProvider>,
  );
  expect(screen.getByRole('alert').textContent).toContain(says);
});

describe('the parked events list', () => {
  it('"Send again" posts the event’s workspace, schema and id', async () => {
    const action = vi.fn(async (_form: FormData) => {});
    const event = {
      workspaceId: request.workspaceId,
      workspaceName: 'Northwind Talent',
      schema: 'candidates',
      id: '0190d4a2-0000-7000-8000-0000000000e1',
      type: 'PersonCreated.v1',
      reason: 'no queue for event type',
      occurredAt: request.requestedAt,
    };
    render(
      <IntlProvider {...intl}>
        <ParkedEvents rows={[event]} action={action} />
      </IntlProvider>,
    );
    // The stored code is shown in words.
    expect(screen.getByText('No queue takes this event type')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send again: PersonCreated.v1' }));
    const form = action.mock.calls[0]?.[0] as FormData;
    expect(Object.fromEntries(form)).toMatchObject({
      workspaceId: event.workspaceId,
      schema: 'candidates',
      id: event.id,
    });
  });
});
