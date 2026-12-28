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
  personId: '0190d4a2-0000-7000-8000-0000000000c1',
  requestedAt: new Date('2027-01-01T09:00:00Z'),
  dueAt: new Date('2027-01-31T09:00:00Z'),
  daysLeft: 30,
  overdue: false,
  status: 'open',
  handledBy: null,
  handledByName: null,
};

const queue = (rows: PrivacyRow[]) =>
  render(
    <IntlProvider {...intl}>
      <PrivacyQueue rows={rows} renderAction={(_row, name) => <button type="button">Change {name}</button>} />
    </IntlProvider>,
  );

describe('the deletion request queue', () => {
  it('shows the request, workspace, dates and status, by opaque id and three characters only', () => {
    queue([request]);
    const row = screen.getAllByRole('row')[1] as HTMLElement;
    expect(row.textContent).toContain(request.requestId);
    expect(row.textContent).toContain(request.personId);
    expect(row.textContent).toContain('Candidate · …204');
    expect(row.textContent).toContain('Northwind Talent');
    expect(row.textContent).toContain('1 January 2027');
    expect(row.textContent).toContain('Due in 30 days');
    expect(within(row).getByText('Open')).toBeTruthy();
    expect(row.textContent).not.toContain('@');
  });

  it('an overdue request has the word "Overdue" beside an icon', () => {
    queue([{ ...request, daysLeft: 0, overdue: true }]);
    expect(screen.getByText('Overdue').querySelector('svg')).toBeTruthy();
  });

  it('says so when there are none', () => {
    queue([]);
    expect(screen.getByText('No deletion requests. Requests appear here when a candidate asks.')).toBeTruthy();
  });
});

it('a refused "Done" says the data is still being erased', () => {
  const view = {
    open: true,
    onOpenChange: () => {},
    refused: true,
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
  expect(screen.getByRole('alert').textContent).toContain('still being erased');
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
