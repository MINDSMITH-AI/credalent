// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { toCalendarEntries } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { ActionCell, RowActions } from './InterviewsList.tsx';
import { InterviewPanel } from './InterviewPanel.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (over: Partial<InterviewRow>): InterviewRow => ({
  id: 'i1',
  candidate: 'Priya Nair',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  interviewer: null,
  interviewerUserId: '0190d4a2-0000-7000-8000-0000000a1e5a',
  scheduledAt: '2026-11-20T10:00:00.000Z',
  today: false,
  status: 'scheduled',
  dueDays: null,
  competencies: [],
  nextRound: null,
  guide: null,
  meetingUrl: 'https://teams.microsoft.com/l/meetup-join/synthetic',
  meetingTool: 'teams',
  applicationId: 'a1',
  jobId: 'j1',
  panel: null,
  ownerJoin: null,
  ...over,
});

const noop = () => {};
const handlers = {
  onSchedule: noop,
  start: { pending: false, onStart: noop },
  planNext: { pending: false, outcome: null, onPlan: noop },
  onMeetingLink: noop,
  onPanel: noop,
};
const none = { onSchedule: null, start: null, planNext: null, onMeetingLink: null, onPanel: null };

const entryOf = (...rows: InterviewRow[]) => {
  const entry = toCalendarEntries(rows, 'Asia/Dubai').entries[0];
  if (!entry) throw new Error('no entry');
  return entry;
};
const panel = (rows: InterviewRow[], actions: ComponentProps<typeof RowActions>['value'] = handlers) =>
  render(
    <IntlProvider {...intl}>
      <RowActions value={actions}>
        <InterviewPanel entry={entryOf(...rows)} onClose={noop} onCloseFocus={noop} />
      </RowActions>
    </IntlProvider>,
  );
const names = (root: HTMLElement) =>
  within(root)
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? b.textContent);

describe('Scenario: Join and start from the calendar', () => {
  it('shows the candidate, job, round, interviewer, time and status', () => {
    panel([row({})]);
    const dialog = screen.getByRole('dialog', { name: 'Round 1 with Priya Nair' });
    expect(dialog.textContent).toContain('Senior AI Engineer');
    expect(dialog.textContent).toContain('You');
    expect(dialog.textContent).toContain('20 Nov, 14:00');
    expect(dialog.textContent).toContain('Scheduled');
  });

  // SAFETY: mutation check: rel="noopener" without noreferrer -> this test failed
  it('opens the meeting link in a new window without leaking the opener', () => {
    panel([row({})]);
    const join = screen.getByRole('link', { name: /Join the call in Teams/ });
    expect(join.getAttribute('href')).toBe('https://teams.microsoft.com/l/meetup-join/synthetic');
    expect(join.getAttribute('target')).toBe('_blank');
    expect(join.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('Scenario: No meeting link', () => {
  it('has no join action and offers "Add meeting link"', () => {
    panel([row({ meetingUrl: null, meetingTool: null })]);
    expect(screen.queryByRole('link', { name: /Join the call/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add meeting link for Priya Nair' })).toBeTruthy();
  });

  it('a viewer who may not read the link sees only which tool is saved', () => {
    panel([row({ meetingUrl: null })], none);
    expect(screen.queryByRole('link', { name: /Join the call/ })).toBeNull();
    expect(screen.getByText('Teams meeting link saved')).toBeTruthy();
  });
});

describe('the panel offers what the list offers', () => {
  const statuses: InterviewRow['status'][] = ['scheduled', 'in_progress', 'scorecard_due', 'completed'];
  it.each(statuses.flatMap((status) => [[status, true] as const, [status, false] as const]))(
    '%s, with scheduling rights %s',
    (status, canSchedule) => {
      const r = row({
        status,
        scheduledAt: '2026-11-20T10:00:00.000Z',
        dueDays: status === 'scorecard_due' ? 2 : null,
        guide: 'ready',
        nextRound: status === 'completed' ? { round: 2, name: null } : null,
        // Without scheduling rights the viewer is the interviewer (interviewer null), as in the list.
      });
      const actions = canSchedule ? handlers : { ...none, start: handlers.start };
      const list = render(
        <IntlProvider {...intl}>
          <RowActions value={actions}>
            <ActionCell row={r} />
          </RowActions>
        </IntlProvider>,
      );
      const expected = [...list.container.querySelectorAll('button, a')].map(
        (el) => el.getAttribute('aria-label') ?? el.textContent,
      );
      cleanup();
      panel([r], actions);
      const dialog = screen.getByRole('dialog');
      const inPanel = [...dialog.querySelectorAll('button, a')]
        .filter((el) => !/^(Close|Join the call)/.test(el.getAttribute('aria-label') ?? el.textContent ?? ''))
        .map((el) => el.getAttribute('aria-label') ?? el.textContent);
      expect(inPanel).toEqual(expected);
    },
  );
});

describe('a round with several interviewers', () => {
  it('is one panel naming each interviewer with their own status', () => {
    panel([
      row({ id: 'x', interviewer: 'Head of Engineering', status: 'completed', meetingUrl: null, meetingTool: null }),
      row({ id: 'y', interviewerUserId: 'u2' }),
    ]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Head of Engineering')).toBeTruthy();
    expect(within(dialog).getByText('You')).toBeTruthy();
    expect(within(dialog).getByText('Completed')).toBeTruthy();
    expect(names(dialog)).toContain('Start interview with Priya Nair');
  });
});
