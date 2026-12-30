// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import RoleRequestsError from '@/app/(ops)/ops/requests/error.tsx';
import { canDecline, type RoleRequestList } from '../domain/roleRequests.ts';
import { RoleRequestActions } from './RoleRequestActions.tsx';
import { RoleRequestsList } from './RoleRequestsList.tsx';

// AIV-P5-016: the role requests list and a request's two actions. Synthetic visitor.
vi.mock('@/features/status-page/hooks/withReportedError.tsx', () => ({
  withReportedError: (_: string, component: unknown) => component,
}));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const request = {
  id: '0190d4a2-0000-7000-8000-0000000005c1',
  name: 'Nadia Rahman',
  email: 'nadia@example.com',
  role: 'Actuarial analyst',
  note: 'Two hires in March.',
  status: 'open' as const,
  receivedAt: new Date('2026-12-01T09:00:00Z'),
};
const list: RoleRequestList = {
  filter: 'open',
  page: 1,
  counts: { open: 1, handled: 0, declined: 0 },
  rows: [request],
};

function List({ value }: { value: RoleRequestList }) {
  const [openId, onOpen] = useState<string | null>(null);
  return (
    <RoleRequestsList
      list={value}
      openId={openId}
      onOpen={onOpen}
      done={null}
      onFilterChange={() => {}}
      renderActions={() => 'actions'}
    />
  );
}

function Actions({ onDecline }: { onDecline: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return (
    <RoleRequestActions
      request={request}
      view={{
        handling: false,
        onHandle: () => {},
        failed: false,
        declineOpen: open,
        onDeclineOpenChange: setOpen,
        note,
        onNoteChange: setNote,
        canDecline: canDecline(note),
        onDecline,
      }}
    />
  );
}

const page = (value: RoleRequestList, done: 'handled' | null) => (
  <IntlProvider {...intl}>
    <RoleRequestsList
      list={value}
      openId={null}
      onOpen={() => {}}
      done={done}
      onFilterChange={() => {}}
      renderActions={() => <button type="button">Act</button>}
    />
  </IntlProvider>
);

describe('role requests', () => {
  it('Scenario: lists the job, the received time and the email, with the note behind the arrow', async () => {
    show(<List value={list} />);
    expect(screen.getByRole('radio', { name: 'Open 1' })).toHaveProperty('checked', true);
    const table = screen.getByRole('table', { name: 'Job requests from the website' });
    expect(within(table).getByText('Actuarial analyst')).toBeTruthy();
    expect(within(table).getByText('nadia@example.com')).toBeTruthy();
    expect(within(table).getByText(/13:00 Gulf time/)).toBeTruthy();
    expect(screen.queryByText(/Two hires in March/)).toBeNull();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show details of the request for Actuarial analyst from nadia@example.com',
      }),
    );
    expect(screen.getByText('Their note: Two hires in March.')).toBeTruthy();
  });

  it('moves focus to the confirmation when the row acted on is gone', async () => {
    const emptied = { ...list, counts: { open: 0, handled: 1, declined: 0 }, rows: [] };
    const view = render(page(list, null));
    screen.getByRole('button', { name: 'Act' }).focus();
    view.rerender(page(emptied, 'handled'));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Marked as handled.'));
  });

  it('Scenario: Empty', () => {
    show(<List value={{ ...list, counts: { open: 0, handled: 0, declined: 0 }, rows: [] }} />);
    expect(screen.getByText('No open requests.')).toBeTruthy();
  });

  it('Scenario: Error says the requests could not be loaded and offers to try again', async () => {
    const retry = vi.fn();
    show(<RoleRequestsError error={new Error('nadia@example.com')} retry={retry} />);
    expect(screen.getByText('We could not load requests. Try again.')).toBeTruthy();
    expect(screen.queryByText(/nadia@example\.com/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });

  it('"Decline" comes before "Mark handled", on screen and for Tab (AIV-P2-248)', async () => {
    show(<Actions onDecline={async () => {}} />);
    const [decline, handle] = screen.getAllByRole('button');
    expect([decline?.textContent, handle?.textContent]).toEqual(['Decline', 'Mark handled']);
    decline?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(handle);
  });

  it('Scenario: Declining needs a note of 10 characters', async () => {
    const onDecline = vi.fn(async () => {});
    show(<Actions onDecline={onDecline} />);
    await userEvent.click(screen.getByRole('button', { name: 'Decline: Actuarial analyst from nadia@example.com' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline the request for Actuarial analyst?' });
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Note/ }), 'Too short');
    expect(confirm).toHaveProperty('disabled', true);
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Note/ }), ' to judge');
    await userEvent.click(confirm);
    expect(onDecline).toHaveBeenCalled();
  });
});
