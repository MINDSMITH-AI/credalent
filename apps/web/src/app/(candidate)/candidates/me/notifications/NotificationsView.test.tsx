// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationItem } from '@/features/candidate-notifications/domain/notifications.ts';
import { NotificationsView } from './NotificationsView.tsx';

// AIV-P2-193, AIV-P2-194: the candidate's list, email switches and question box.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const NOW = new Date('2026-12-01T05:00:00.000Z');
const item = (over: Partial<NotificationItem>): NotificationItem => ({
  id: 'a',
  subject: 'received',
  needsYou: false,
  isNew: false,
  updatedAt: new Date('2026-12-01T03:00:00.000Z'),
  jobTitle: 'Senior AI Engineer',
  company: 'A BNPL fintech',
  count: 0,
  names: [],
  requestId: null,
  time: null,
  moved: false,
  question: null,
  answers: [],
  ...over,
});
const ITEMS = [
  item({ id: 'p', subject: 'proof_asked', needsYou: true, isNew: true, count: 1, names: ['Evals'], requestId: 'r1' }),
  item({ id: 'i', subject: 'interview', needsYou: true, moved: true, time: new Date('2026-12-09T10:00:00.000Z') }),
  item({ id: 'r' }),
];
const actions = vi.hoisted(() => ({
  clearNotification: vi.fn(async () => 'ok' as const),
  markAllRead: vi.fn(async () => 'ok' as const),
  setEmailChoice: vi.fn(async () => 'ok' as const),
  askQuestion: vi.fn(),
}));
vi.mock('@/features/candidate-notifications/services/actions.ts', () => actions);
beforeEach(() => vi.clearAllMocks());

const show = (items = ITEMS) =>
  render(
    <IntlProvider {...intl}>
      <NotificationsView items={items} choices={{ asked: true, interview: true, news: true, card: false }} now={NOW} />
    </IntlProvider>,
  );

describe('Candidate notifications', () => {
  it('groups what needs the candidate, with one button each, and counts it; axe finds nothing', async () => {
    const { container } = show();
    const needs = within(screen.getByRole('region', { name: 'Needs you' }));
    expect(needs.getByRole('link', { name: /^Share it/ }).getAttribute('href')).toBe('/candidates/me/requests/r1');
    expect(needs.getByRole('link', { name: /^See the time/ })).toBeTruthy();
    expect(needs.getByText('A BNPL fintech asks for one thing')).toBeTruthy();
    expect(needs.getByText('Your interview moved to 14:00')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Good to know' })).getByText('We received your application'),
    ).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Needs you 2' })).toBeTruthy();
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('filters by tab, clears a row, undoes it and marks all read', async () => {
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Good to know' }));
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Clear: We received your application' }));
    expect(actions.clearNotification).toHaveBeenCalledWith('r', false);
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(actions.clearNotification).toHaveBeenLastCalledWith('r', true);
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(actions.markAllRead).toHaveBeenCalledOnce();
  });

  it('says so when there is nothing, and when a change fails', async () => {
    show([]);
    expect(screen.getByRole('heading', { name: 'You are all caught up' })).toBeTruthy();
    actions.markAllRead.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('That did not work. Try again.')).toBeTruthy();
  });

  it('saves a switch as it is ticked; interview emails cannot be turned off', async () => {
    show();
    const news = screen.getByRole('checkbox', { name: 'News about your application, email' });
    await userEvent.click(news);
    expect(actions.setEmailChoice).toHaveBeenCalledWith({ subject: 'news', email: false });
    expect(screen.getByRole('checkbox', { name: 'Interview times, email' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Turning these off never changes your score.')).toBeTruthy();
  });

  it('Ask a question: Cancel keeps nothing, empty and over-long say why, and a sent one says so', async () => {
    const { container } = show();
    const user = userEvent.setup();
    const open = async () => user.click(screen.getByRole('button', { name: 'Ask a question' }));
    await open();
    await user.type(screen.getByLabelText('Your question'), 'Synthetic draft');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await open();
    const box = screen.getByLabelText('Your question');
    expect(box).toHaveProperty('value', '');
    expect(document.activeElement).toBe(box);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Write your question first.')).toBeTruthy();
    await user.click(box);
    await user.paste('a'.repeat(5001));
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Keep it under 5,000 characters.')).toBeTruthy();
    expect(actions.askQuestion).not.toHaveBeenCalled();
    expect((await axe.run(container)).violations).toEqual([]);

    await user.clear(box);
    await user.type(box, 'Synthetic: I cannot upload my file.');
    actions.askQuestion.mockResolvedValueOnce({ state: 'limited', retryAt: new Date('2026-12-02T05:00:00.000Z') });
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/You can send another after 2 December/)).toBeTruthy();
    actions.askQuestion.mockResolvedValueOnce({ state: 'sent' });
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent. The answer will show here.')).toBeTruthy();
    // The same box sends the same key, so a second press is the same question.
    const keys = actions.askQuestion.mock.calls.map(([sent]) => (sent as { requestKey: string }).requestKey);
    expect(new Set(keys).size).toBe(1);
  });
});
