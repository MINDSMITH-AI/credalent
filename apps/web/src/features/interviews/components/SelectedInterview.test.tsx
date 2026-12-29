// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { toCalendarEntries, type CalendarEntry, type CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import { RowActions } from './InterviewsList.tsx';
import { SelectedInterview } from './SelectedInterview.tsx';
import { TimeOfferActions } from './TimeOffer.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (consent: InterviewRow['consent']) =>
  ({
    id: 'i1',
    candidate: 'Daniel Novak',
    job: 'Senior AI Engineer',
    jobId: '0190d4a2-0000-7000-9000-00000000000a',
    round: 1,
    roundName: null,
    interviewer: null,
    scheduledAt: '2026-12-08T10:00:00.000Z',
    status: 'scheduled',
    competencies: [],
    client: null,
    match: null,
    guide: null,
    meetingUrl: null,
    ...(consent !== undefined && { consent }),
  }) as unknown as InterviewRow;

const schedule = {
  onOpen: () => {},
  onInvite: () => {},
  canInvite: true,
} as unknown as ScheduleView;

const show = (consent: InterviewRow['consent'], early = false) => {
  const entry = {
    id: 'i1',
    start: '2026-12-08T10:00:00.000Z',
    end: '2026-12-08T11:00:00.000Z',
    day: '2026-12-08',
    status: 'scheduled',
    look: early ? 'upcoming' : 'scheduled',
    early,
    rows: [{ ...row(consent), ...(early && { early: true }) }],
  } as unknown as CalendarEntry;
  const view = {
    selected: entry,
    timeZone: 'Asia/Dubai',
    now: new Date('2026-12-08T08:00:00.000Z'),
  } as unknown as CalendarView;
  render(
    <IntlProvider {...intl}>
      <SelectedInterview view={view} schedule={schedule} />
    </IntlProvider>,
  );
};

describe('SelectedInterview consent lines', () => {
  // SAFETY: mutation check: rendered ConsentLines whatever the consent (dropped `!== undefined`) -> the not-visible case failed
  it('a member who may not see the answers (consent undefined) gets no consent lines, not "Notes only"', () => {
    show(undefined);
    expect(screen.queryByText('Notes only · no transcription')).toBeNull();
    expect(screen.queryByText('No tasks')).toBeNull();
  });

  it('a visible interview with no answer reads as notes only', () => {
    show(null);
    expect(screen.getByText('Notes only · no transcription')).toBeTruthy();
  });
});

// AIV-P1-487
// SAFETY: mutation check: dropped the early checks from SelectedInterview -> this test failed (Reschedule offered)
describe('A scorecard in before the interview time', () => {
  it('says so and offers no Reschedule, invitation or interviewer change', () => {
    show(null, true);
    expect(screen.getByText(/Scorecard submitted before the scheduled time/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /invitation/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add interviewer/ })).toBeNull();
  });

  it('a booked interview still offers them', () => {
    show(null, false);
    expect(screen.getByRole('button', { name: /Reschedule/ })).toBeTruthy();
  });
});

const entryOf = (rows: InterviewRow[]) => ({
  id: 'i1',
  start: '2026-12-08T10:00:00.000Z',
  end: '2026-12-08T11:00:00.000Z',
  day: '2026-12-08',
  status: 'scheduled',
  early: false,
  rows,
});

/** Opens the panel's menu for these interviewers' rows and returns its words. */
const openMenu = async (rows: InterviewRow[], onPanel = vi.fn()) => {
  const selected = { ...entryOf(rows), look: 'upcoming' } as unknown as CalendarEntry;
  const view = { selected, timeZone: 'Asia/Dubai', now: new Date('2026-12-07T08:00:00.000Z') };
  const value = {
    onSchedule: () => {},
    start: { pending: false, onStart: vi.fn() },
    planNext: null,
    onMeetingLink: vi.fn(),
    onPanel,
    onLink: null,
  };
  render(
    <IntlProvider {...intl}>
      <RowActions value={value}>
        <SelectedInterview view={view as unknown as CalendarView} schedule={schedule} />
      </RowActions>
    </IntlProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'More actions for the interview with Daniel Novak' }));
  return within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.textContent);
};

// AIV-P1-724: the panel is narrow, so what the list also offers is in the shared menu, on the row of the main actions.
describe('Scenario: The panel’s other actions are in one menu', () => {
  it('holds the invitation, start, meeting link and interviewers, and nothing the row already shows', async () => {
    expect(await openMenu([row(undefined)])).toEqual([
      'Send invitation',
      'Start interview',
      'Add meeting link',
      'Add interviewer',
    ]);
    expect(screen.getAllByRole('button', { name: /Reschedule/ })).toHaveLength(1);
  });

  it('removes a waiting guest from the round', async () => {
    const onPanel = vi.fn();
    const guest = { invitationId: 'inv-1', name: 'Daniel Reyes' };
    await openMenu([{ ...row(undefined), guestsWaiting: [guest] }], onPanel);
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Remove Daniel Reyes (not accepted yet) from the round' }),
    );
    expect(onPanel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'i1' }), 'removeGuest', guest);
  });

  it('with two interviewers, each item says whose part it changes', async () => {
    const items = await openMenu([row(undefined), { ...row(undefined), id: 'i2', interviewer: 'Rami Panel' }]);
    expect(items).toContain('You: Add meeting link');
    expect(items).toContain('Rami Panel: Add meeting link');
  });
});

// AIV-P1-713: "its details link to the job workspace".
describe('Scenario: Calendar details link to the job', () => {
  it('links the selected interview to its job', () => {
    show(undefined);
    expect(
      screen.getByRole('link', { name: 'Open the job workspace for Senior AI Engineer' }).getAttribute('href'),
    ).toBe('/app/jobs/0190d4a2-0000-7000-9000-00000000000a/interviews');
  });
});

// AIV-P1-311: the chosen interview's match, what it tests and its time, for who may read them (loadInterviews.test.ts).
describe('SelectedInterview details', () => {
  it('shows the match in the one notation and what the interview tests, with no dialog', () => {
    const entry = {
      id: 'i1',
      start: '2026-12-09T09:00:00.000Z',
      end: '2026-12-09T09:45:00.000Z',
      day: '2026-12-09',
      status: 'scheduled',
      look: 'upcoming',
      early: false,
      rows: [{ ...row(undefined), match: { backed: 64, upTo: 78 }, competencies: ['System design'] }],
    } as unknown as CalendarEntry;
    const view = { selected: entry, timeZone: 'Asia/Dubai', now: new Date('2026-12-08T08:00:00.000Z') };
    render(
      <IntlProvider {...intl}>
        <SelectedInterview view={view as unknown as CalendarView} schedule={schedule} />
      </IntlProvider>,
    );
    expect(screen.getByRole('img', { name: '64 of 100 backed by evidence · up to 78 if claims hold' })).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toBe('System design');
    expect(screen.getByText(/13:00 to 13:45/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// AIV-P1-314 Scenario: My own scorecard in a shared round
describe('A round with several interviewers', () => {
  const start = '2026-12-08T10:00:00.000Z';
  const call = { meetingUrl: 'https://teams.microsoft.com/l/meetup-join/synthetic', meetingTool: 'teams' as const };
  const part = (id: string, interviewer: string | null, status: InterviewRow['status']) => ({
    ...row(undefined),
    ...call,
    id,
    applicationId: 'a1',
    interviewer,
    status,
    scheduledAt: start,
  });
  /** Rami Panel's interview is started; mine is as given. */
  const chosen = (mine: InterviewRow['status'], now: Date) => {
    const rows = [part('i-rami', 'Rami Panel', 'in_progress'), part('i-mine', null, mine)];
    const [selected] = toCalendarEntries(rows, 'Asia/Dubai', now).entries;
    const onRemind = vi.fn();
    render(
      <IntlProvider {...intl}>
        <TimeOfferActions
          value={{
            offer: null,
            reminder: { offered: true, states: {}, pendingId: null, askedId: null, error: null, onRemind },
          }}
        >
          <SelectedInterview
            view={{ selected, timeZone: 'Asia/Dubai', now } as unknown as CalendarView}
            schedule={null}
          />
        </TimeOfferActions>
      </IntlProvider>,
    );
    return onRemind;
  };

  it('opens your scorecard and offers your reminder, also when only a colleague’s scorecard is started', () => {
    const onRemind = chosen('scorecard_due', new Date('2026-12-08T11:00:00.000Z'));
    expect(screen.getByRole('link', { name: 'Fill in scorecard' }).getAttribute('href')).toBe('/app/interviews/i-mine');
    screen.getByRole('button', { name: 'Remind me at 17:00' }).click();
    expect(onRemind).toHaveBeenCalledExactlyOnceWith('i-mine');
  });

  it('keeps "Join" in front when a colleague started before the booked time', () => {
    chosen('scheduled', new Date('2026-12-08T09:50:00.000Z'));
    // A link on the panel itself, not an item of the closed menu.
    expect(screen.getByRole('link', { name: /^Join on Teams/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open scorecard' }).getAttribute('href')).toBe('/app/interviews/i-mine');
  });
});
