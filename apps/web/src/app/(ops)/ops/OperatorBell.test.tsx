// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BellPanel, BellRow } from '@/features/ops/domain/bell.ts';
import { BELL_POLL_MS, useOperatorBell } from '@/features/ops/hooks/useOperatorBell.ts';
import { OperatorBell } from '@/features/ops/components/OperatorBell.tsx';
import { ArrivalToast } from '@/features/polling/components/ArrivalToast.tsx';

// AIV-P2-230, AIV-P2-231: the operator bell with its controller; only the two services are stood in for.
let pathname = '/ops';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
const openBell = vi.fn<() => Promise<BellPanel>>();
const setBellEmail = vi.fn<(on: boolean) => Promise<{ ok: boolean }>>();
vi.mock('@/features/ops/services/bell.ts', () => ({
  openBell: () => openBell(),
  setBellEmail: (on: boolean) => setBellEmail(on),
}));
const count = vi.fn<() => Response>();
const answer = (waiting: number, partial = false) =>
  count.mockReturnValue(Response.json({ waiting, approvals: null, partial }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  pathname = '/ops';
  vi.stubGlobal('fetch', async () => count().clone());
  answer(2);
  openBell.mockReset().mockResolvedValue(panel());
  setBellEmail.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

const row = (fields: Partial<BellRow>): BellRow => ({
  key: 'approval:w',
  kind: 'approval',
  title: 'A workspace waits for approval',
  line: 'Demo Hiring Co',
  age: '45 min',
  href: '/ops/approvals',
  isNew: false,
  ...fields,
});
const panel = (fields: Partial<BellPanel> = {}): BellPanel => ({
  needs: [row({})],
  news: [
    row({
      key: 'joined:0',
      kind: 'team',
      title: 'A person joined the team',
      line: null,
      href: '/ops/team',
      isNew: true,
    }),
  ],
  more: [],
  unread: [],
  waiting: 1,
  approvals: 1,
  email: true,
  ...fields,
});
function Bell() {
  return <OperatorBell view={useOperatorBell()} />;
}
const tree = () => (
  <IntlProvider {...intl}>
    <Bell />
  </IntlProvider>
);
const bell = (name: string) => screen.findByRole('button', { name });
const open = async () => {
  const rendered = render(tree());
  await userEvent.click(await bell('Notifications, 2 things need you'));
  return { ...rendered, dialog: await screen.findByRole('dialog', { name: 'What needs you' }) };
};

describe('The number', () => {
  it('is read after the page, on a page change and when the window has the focus again', async () => {
    const { rerender } = render(tree());
    expect((await bell('Notifications, 2 things need you')).textContent).toBe('2');
    answer(1);
    pathname = '/ops/approvals';
    rerender(tree());
    await bell('Notifications, 1 thing needs you');
    answer(0);
    act(() => void window.dispatchEvent(new Event('focus')));
    expect((await bell('Notifications')).textContent).toBe('');
    expect(openBell).not.toHaveBeenCalled();
  });

  it('takes the approvals from the opened panel, and reads them again when the panel cannot be read', async () => {
    const { result } = renderHook(() => useOperatorBell());
    await waitFor(() => expect(result.current.count?.waiting).toBe(2));
    openBell.mockResolvedValue(panel({ approvals: 4 }));
    act(() => result.current.onOpenChange(true));
    await waitFor(() => expect(result.current.count?.approvals).toBe(4));
    openBell.mockRejectedValue(new Error('down'));
    count.mockReturnValue(Response.json({ waiting: 1, approvals: 3, partial: false }));
    act(() => result.current.onRetry());
    await waitFor(() => expect(result.current.count?.approvals).toBe(3));
  });

  it('keeps the last number when a read fails, and never says nothing when a source could not be read', async () => {
    render(tree());
    await bell('Notifications, 2 things need you');
    count.mockReturnValue(new Response(null, { status: 500 }));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(count).toHaveBeenCalled());
    await bell('Notifications, 2 things need you');
    answer(0, true);
    act(() => void window.dispatchEvent(new Event('focus')));
    await bell('Notifications, something could not be read');
  });
});

function BellAndToast() {
  const view = useOperatorBell();
  return (
    <>
      <OperatorBell view={view} />
      <ArrivalToast count={view.arrived} onSeen={view.onSeen} onView={() => view.onOpenChange(true)} />
    </>
  );
}
const toast = () => screen.queryAllByText('New notification').length > 0;
const minute = () => act(() => vi.advanceTimersByTimeAsync(BELL_POLL_MS));

describe('The arrival toast (AIV-P2-247)', () => {
  it('pops when the minute read finds more, opens the bell from "View", and stops asking once refused', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <IntlProvider {...intl}>
        <BellAndToast />
      </IntlProvider>,
    );
    await bell('Notifications, 2 things need you');
    expect(toast()).toBe(false);
    // A source that could not be read is back: the higher number is not news.
    answer(1, true);
    await minute();
    answer(4);
    await minute();
    expect(toast()).toBe(false);
    // SAFETY: mutation check: `!(partial.current && !found.partial)` put back to `!partial.current` -> this failed
    // While one stays unread, a rise in the others is still news.
    answer(4, true);
    await minute();
    answer(5, true);
    await minute();
    expect(toast()).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(toast()).toBe(false);
    answer(4);
    await minute();

    answer(5);
    await minute();
    expect(toast()).toBe(true);
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole('button', { name: 'View' }));
    expect(await screen.findByRole('dialog', { name: 'What needs you' })).toBeDefined();
    expect(toast()).toBe(false);
    // The open panel lists what comes next.
    answer(6);
    await minute();
    expect(toast()).toBe(false);

    count.mockClear().mockReturnValue(new Response(null, { status: 403 }));
    await minute();
    await minute();
    expect(count).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe('The panel', () => {
  it('lists what needs me and what is good to know, each a link to its page, with no way to change anything', async () => {
    const { dialog } = await open();
    const needs = await within(dialog).findByRole('region', { name: 'Needs you' });
    expect(within(needs).getByRole('link').getAttribute('href')).toBe('/ops/approvals');
    expect(within(needs).getByRole('link').textContent).toBe('A workspace waits for approvalDemo Hiring Co45 min');
    const news = within(dialog).getByRole('region', { name: 'Good to know' });
    expect(within(news).getByRole('link', { name: /^New:\s?A person joined the team/ })).toBeTruthy();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Close']);
    // Its own read is the number too.
    expect(screen.getByRole('button', { name: 'Notifications, 1 thing needs you', hidden: true })).toBeTruthy();
    const found = await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
  });

  it('opens with Tab and Enter, and gives the focus back to the bell on Escape', async () => {
    render(tree());
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Notifications/);
  });

  it('says there is nothing new only when everything was read', async () => {
    openBell.mockResolvedValue(panel({ needs: [], news: [], waiting: 0 }));
    const { dialog } = await open();
    expect(await within(dialog).findByText('There is nothing new')).toBeTruthy();
    cleanup();
    openBell.mockResolvedValue(
      panel({ needs: [], news: [], waiting: 0, unread: ['Support requests could not be read'] }),
    );
    const again = await open();
    expect((await within(again.dialog).findByRole('alert')).textContent).toBe('Support requests could not be read');
    expect(within(again.dialog).queryByText('There is nothing new')).toBeNull();
  });

  it('says it is reading, and offers another try when the read fails', async () => {
    const reading = Promise.withResolvers<BellPanel>();
    openBell.mockReturnValueOnce(reading.promise);
    const { dialog } = await open();
    expect(within(dialog).getByText('Reading what needs you…')).toBeTruthy();
    await act(async () => reading.reject(new Error('down')));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByRole('region', { name: 'Needs you' })).toBeTruthy();
  });

  it('links to the page with the rest of a long kind', async () => {
    openBell.mockResolvedValue(panel({ more: [{ kind: 'approval', count: 7, href: '/ops/approvals' }] }));
    const { dialog } = await open();
    expect(await within(dialog).findByRole('link', { name: 'Workspaces to approve: 7 more' })).toBeTruthy();
  });
});

describe('The email switch', () => {
  it('is on by default, turns off from the keyboard, and stays as it was when the change is not saved', async () => {
    const { dialog } = await open();
    const email = await within(dialog).findByRole<HTMLInputElement>('checkbox', { name: 'Email me what waits' });
    expect(email.checked).toBe(true);
    email.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(email.checked).toBe(false));
    expect(setBellEmail).toHaveBeenLastCalledWith(false);
    setBellEmail.mockRejectedValue(new Error('down'));
    await userEvent.click(email);
    expect((await within(dialog).findByRole('alert')).textContent).toBe('That change was not saved. Try again.');
    expect(email.checked).toBe(false);
  });
});
