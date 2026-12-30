// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  iconOf,
  type NotificationList as List,
  type NotificationView,
} from '@/features/notifications/domain/notifications.ts';
import { BELL_POLL_MS, useNotificationBell } from '@/features/notifications/hooks/useNotificationBell.ts';
import { NotificationBell } from '@/features/notifications/components/NotificationBell.tsx';
import { ArrivalToast } from '@/features/polling/components/ArrivalToast.tsx';
import { NotificationsPage } from '@/features/notifications/components/NotificationsPage.tsx';

// AIV-P2-180, AIV-P2-181: the bell with its real controller over faked actions, and the page's list and pager. The
// reads' own rules are tests/integration/src/notification-inbox.test.ts. Synthetic cast only (personas.md).
const actions = vi.hoisted(() => ({
  loadBell: vi.fn(),
  markNotificationSeen: vi.fn(async () => {}),
  markAllNotificationsRead: vi.fn(async () => {}),
  clearNotification: vi.fn(async (_id: string) => {}),
  undoClearNotification: vi.fn(async (_id: string) => {}),
}));
vi.mock('@/features/notifications/services/notificationActions.ts', () => actions);

const row = (id: string, title: string, more: Partial<NotificationView> = {}): NotificationView => ({
  id,
  group: 'needs_you',
  when: 'recent',
  title,
  line: 'QA Automation Engineer.',
  action: { label: 'Fill it in', href: `/app/interviews/${id}` },
  age: '2 h',
  icon: 'clock',
  isNew: true,
  done: false,
  ...more,
});
const due = row('1', 'Scorecard due today');
let stored: NotificationView[];
const list = (): List => ({
  rows: stored,
  total: stored.length,
  waiting: stored.filter((r) => r.group === 'needs_you' && !r.done).length,
  page: 1,
});
let workspace = 'a';
const number = vi.fn(async () => Response.json({ waiting: list().waiting, workspace }));
const nothing = () => {};
// "How we tell you" beside the list is HowWeTellYou.test.tsx.
const choicesForm = {
  choices: { appOff: [], emailOff: [], quiet: true, digest: true },
  failed: false,
  onChange: nothing,
  onRetry: nothing,
};

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  workspace = 'a';
  stored = [
    due,
    row('2', 'Hessa Al Mazrouei sent evidence'),
    row('3', 'An email did not arrive'),
    row('4', '12 new CVs came in', { group: 'good_to_know', isNew: false }),
  ];
  actions.loadBell.mockImplementation(async () => list());
  actions.clearNotification.mockImplementation(async (id) => void (stored = stored.filter((r) => r.id !== id)));
  actions.undoClearNotification.mockImplementation(async () => void (stored = [due, ...stored]));
  actions.markAllNotificationsRead.mockImplementation(async () => {
    stored = stored.map((r) => ({ ...r, isNew: false }));
  });
  vi.stubGlobal('fetch', number);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function Bell() {
  return <NotificationBell view={useNotificationBell()} />;
}
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bell = () => screen.findByRole('button', { name: 'Notifications, 3 things need you' });
const panel = () => screen.getByRole('dialog', { name: 'Notifications' });

describe('the bell (AIV-P2-180)', () => {
  it('shows what needs me, opens from the keyboard with focus inside, and Escape returns to the bell', async () => {
    const user = userEvent.setup();
    show(<Bell />);
    const button = await bell();
    expect(button.textContent).toBe('3');
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    expect(panel().contains(document.activeElement)).toBe(true);
    expect(await within(panel()).findByRole('radio', { name: 'Needs you · 3' })).toBeDefined();
    expect(within(panel()).getByRole('radio', { name: 'All' })).toBeDefined();
    expect(within(panel()).getByRole('radio', { name: 'Good to know' })).toBeDefined();
    const needs = await within(panel()).findByRole('region', { name: 'Needs you' });
    // The pinned foot has the mark Dialog scrolls a focused row clear of (WCAG 2.4.11).
    const foot = panel().querySelector<HTMLElement>('[data-dialog-footer]');
    expect(foot && within(foot).getByRole('button', { name: 'Mark all as read' })).toBeTruthy();
    expect(within(needs).getAllByRole('listitem')).toHaveLength(3);
    expect(within(needs).getAllByRole('link', { name: 'Fill it in' })[0]?.getAttribute('href')).toBe(
      '/app/interviews/1',
    );
    expect(within(needs).getAllByText('2 h')).toHaveLength(3);
    expect(within(panel()).getByRole('link', { name: 'See all notifications' }).getAttribute('href')).toBe(
      '/app/notifications',
    );
    // jsdom has no layout, so no contrast; the journey runs axe in a browser.
    expect((await axe.run(panel(), { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('shows the owner’s hand-over request with its words, and "Answer" opens the roles page (AIV-P2-233)', async () => {
    const words = (
      intl.messages as { bell: { subject: { owner_hand_over: Record<'title' | 'line' | 'action', string> } } }
    ).bell.subject.owner_hand_over;
    stored = [
      row('9', words.title, {
        line: words.line,
        icon: iconOf.owner_hand_over,
        action: { label: words.action, href: '/app/settings/members/roles' },
      }),
    ];
    show(<Bell />);
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 thing needs you' }));
    const item = await within(panel()).findByRole('listitem');
    expect(item.textContent).toContain('The owner asks you to become the owner');
    expect(item.textContent).toContain('Nothing changes until you answer. You can say yes or no.');
    expect(item.querySelector('svg')).not.toBeNull();
    // The row answers nothing itself: its one button is a link to the hand-over card.
    expect(within(item).getByRole('link', { name: 'Answer' }).getAttribute('href')).toBe('/app/settings/members/roles');
    expect(
      within(item)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Clear: The owner asks you to become the owner']);
  });

  it('closes when a row’s button is used, so the panel does not cover the page it opens', async () => {
    const user = userEvent.setup();
    show(<Bell />);
    await user.click(await bell());
    await user.click((await screen.findAllByRole('link', { name: 'Fill it in' }))[0] as HTMLElement);
    expect(actions.markNotificationSeen).toHaveBeenCalledWith('1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('goes to the notification settings, and closes', async () => {
    const user = userEvent.setup();
    show(<Bell />);
    await user.click(await bell());
    const settings = within(panel()).getByRole('link', { name: 'Notification settings' });
    expect(settings.getAttribute('href')).toBe('/app/notifications#choices-title');
    await user.click(settings);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('clears one with "Undo", and marks all as read without lowering the number', async () => {
    const user = userEvent.setup();
    show(<Bell />);
    await user.click(await bell());
    await user.click(await screen.findByRole('button', { name: 'Clear: Scorecard due today' }));
    expect(await screen.findByText('Cleared')).toBeDefined();
    expect(actions.clearNotification).toHaveBeenCalledWith('1');
    expect(await screen.findByRole('radio', { name: 'Needs you · 2' })).toBeDefined();
    expect(screen.queryByText('Scorecard due today')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(actions.undoClearNotification).toHaveBeenCalledWith('1');
    expect(await screen.findByText('Scorecard due today')).toBeDefined();
    expect(await screen.findByRole('radio', { name: 'Needs you · 3' })).toBeDefined();
    expect(within(panel()).getAllByText('New:')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await vi.waitFor(() => expect(within(panel()).queryByText('New:')).toBeNull());
    expect(screen.getByRole('radio', { name: 'Needs you · 3' })).toBeDefined();
  });

  it('asks for the tab chosen, and says so when a write fails', async () => {
    const user = userEvent.setup();
    show(<Bell />);
    await user.click(await bell());
    await user.click(await screen.findByRole('radio', { name: 'Good to know' }));
    expect(actions.loadBell).toHaveBeenLastCalledWith('good_to_know');
    actions.clearNotification.mockRejectedValueOnce(new Error('synthetic'));
    await user.click(await screen.findByRole('button', { name: 'Clear: Scorecard due today' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not work. Try again.');
    expect(screen.queryByText('Cleared')).toBeNull();
  });

  it('says it is caught up when there is nothing', async () => {
    stored = [];
    const user = userEvent.setup();
    show(<Bell />);
    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('You are all caught up')).toBeDefined();
    expect(screen.getByText('We tell you when something needs you.')).toBeDefined();
  });

  it('shows a placeholder while loading, then "Try again" on a failed read, never a zero', async () => {
    number.mockResolvedValue(new Response(null, { status: 500 }));
    let fail: () => void = nothing;
    actions.loadBell.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error('down')))));
    const user = userEvent.setup();
    show(<Bell />);
    const button = screen.getByRole('button', { name: 'Notifications' });
    await user.click(button);
    expect(screen.getByText('Loading notifications…')).toBeDefined();
    await act(async () => fail());
    expect(screen.getByText('Notifications could not be read')).toBeDefined();
    expect(screen.queryByText('You are all caught up')).toBeNull();
    expect(button.textContent).toBe('');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Scorecard due today')).toBeDefined();
    number.mockImplementation(async () => Response.json({ waiting: list().waiting, workspace }));
  });

  it('reads its number once a minute, and stops when the session is gone', async () => {
    vi.useFakeTimers();
    show(<Bell />);
    await act(() => vi.advanceTimersByTimeAsync(BELL_POLL_MS - 1));
    expect(number).toHaveBeenCalledTimes(1);
    expect(BELL_POLL_MS).toBeGreaterThanOrEqual(60_000);
    number.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => vi.advanceTimersByTimeAsync(BELL_POLL_MS * 3));
    expect(number).toHaveBeenCalledTimes(2);
  });
});

function BellAndToast() {
  const view = useNotificationBell();
  return (
    <>
      <NotificationBell view={view} />
      <ArrivalToast count={view.arrived} onSeen={view.onSeen} href="/app/notifications" />
    </>
  );
}
const toast = (words: string) => screen.queryAllByText(words).length > 0;
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const minute = () => tick(BELL_POLL_MS);
const quiet = () => !toast('New notification') && !toast('2 new notifications');
const arrive = (id: string) => (stored = [...stored, row(id, 'Synthetic')]);

describe('the arrival toast (AIV-P2-247)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    show(<BellAndToast />);
  });

  it('says how many arrived on the minute read, and closes itself after 6 seconds', async () => {
    await tick();
    expect(quiet()).toBe(true);
    arrive('8');
    await minute();
    expect(toast('New notification')).toBe(true);
    expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('/app/notifications');
    // Announced politely, and with nothing of the notification itself.
    expect(document.querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(document.querySelector('[aria-live="assertive"]')).toBeNull();
    expect(toast('Synthetic')).toBe(false);
    await tick(5999);
    expect(toast('New notification')).toBe(true);
    await tick(1);
    expect(quiet()).toBe(true);
    // The next read counts afresh, and the bell keeps the whole number.
    arrive('9');
    arrive('10');
    await minute();
    expect(toast('2 new notifications')).toBe(true);
    expect(screen.getByRole('button', { name: 'Notifications, 6 things need you' })).toBeDefined();
  });

  // SAFETY: mutation check: `live &&` removed from useArrivals.take -> this test failed (a toast after "Undo")
  it('never on the first read, a fall, or my own change', async () => {
    await tick();
    stored = stored.slice(1);
    await minute();
    expect(quiet()).toBe(true);
    // My own "Undo" puts a row back, and the page says so.
    arrive('5');
    await act(async () => void window.dispatchEvent(new Event('credalent:notifications')));
    await tick();
    expect(quiet()).toBe(true);
    await minute();
    expect(quiet()).toBe(true);
  });

  // SAFETY: mutation check: `&& counted.current === found.workspace` removed from readNumber -> this test failed
  it('never for another workspace, switched here or in another tab', async () => {
    await tick();
    workspace = 'b';
    arrive('6');
    arrive('7');
    await minute();
    expect(quiet()).toBe(true);
    // From there on it counts in the new one.
    arrive('8');
    await minute();
    expect(toast('New notification')).toBe(true);
  });

  // SAFETY: mutation check: `!looking.current &&` removed from readNumber -> this test failed
  it('never while the panel is open: it lists what came', async () => {
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 3 things need you' }));
    await tick();
    arrive('5');
    await minute();
    expect(quiet()).toBe(true);
  });

  // SAFETY: mutation check: `&& request === reads.current` removed from readNumber -> this test failed
  it('drops a read that a newer one has overtaken', async () => {
    await tick();
    const late = Promise.withResolvers<Response>();
    number.mockImplementationOnce(() => late.promise);
    await minute();
    arrive('5');
    await act(async () => void window.dispatchEvent(new Event('credalent:notifications')));
    await tick();
    late.resolve(Response.json({ waiting: 9, workspace }));
    await tick();
    expect(screen.getByRole('button', { name: 'Notifications, 4 things need you' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'View' })).toBeNull();
  });

  it('stays quiet when a read fails, and compares the next one with the last number', async () => {
    await tick();
    number.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await minute();
    expect(quiet()).toBe(true);
    expect(screen.getByRole('button', { name: 'Notifications, 3 things need you' })).toBeDefined();
    arrive('5');
    await minute();
    expect(toast('New notification')).toBe(true);
  });
});

describe('the page (AIV-P2-181)', () => {
  const pageActions = {
    busy: false,
    failed: false,
    cleared: false,
    onOpen: vi.fn(),
    onClear: vi.fn(),
    onUndo: vi.fn(),
    onMarkAll: vi.fn(),
    onTabChange: vi.fn(),
  };

  it('sets older rows apart, pages 10 at a time by address, and changes tab from the keyboard', async () => {
    const user = userEvent.setup();
    const rows = [due, row('9', 'Decision recorded', { when: 'week', isNew: false, done: true })];
    const { container } = show(
      <NotificationsPage
        list={{ rows, total: 23, waiting: 4, page: 2 }}
        tab="all"
        actions={pageActions}
        choices={choicesForm}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toBeDefined();
    const earlier = screen.getByRole('region', { name: 'Earlier this week' });
    expect(within(earlier).getByText('Decision recorded')).toBeDefined();
    expect(within(earlier).getByText('Done')).toBeDefined();
    expect(screen.getByText('Page 2 of 3')).toBeDefined();
    expect(screen.getByText('11–20 of 23')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe('/app/notifications');
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/app/notifications?page=3');
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    screen.getByRole('radio', { name: 'All' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(pageActions.onTabChange).toHaveBeenLastCalledWith('needs_you');
  });

  it('is caught up with none', () => {
    show(
      <NotificationsPage
        list={{ rows: [], total: 0, waiting: 0, page: 1 }}
        tab="all"
        actions={pageActions}
        choices={choicesForm}
      />,
    );
    expect(screen.getByText('You are all caught up')).toBeDefined();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
