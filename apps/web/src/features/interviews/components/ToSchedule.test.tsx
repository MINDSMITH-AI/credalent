// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import type { TimeOfferView } from '../domain/timeOffer.ts';
import { TimeOfferActions } from './TimeOffer.tsx';
import { ToSchedule } from './ToSchedule.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (id: string, candidate: string) =>
  ({
    id,
    candidate,
    candidateId: `c-${id}`,
    job: 'Senior AI Engineer',
    jobId: 'j1',
    round: 1,
    roundName: null,
    status: 'in_progress',
    competencies: [],
    match: null,
  }) as unknown as InterviewRow;

const people = (offers: TimeOfferView['offers']) =>
  render(
    <IntlProvider {...intl}>
      <TimeOfferActions value={{ offer: { offers } as TimeOfferView, reminder: null }}>
        <ToSchedule
          view={
            {
              untimed: [{ ...row('i1', 'Huda Al Mansoori'), status: 'to_schedule' }],
              waiting: [],
              finding: null,
              show: 'list',
              timeZone: 'Asia/Dubai',
              onSelect: () => {},
            } as unknown as CalendarView
          }
          schedule={{} as ScheduleView}
        />
      </TimeOfferActions>
    </IntlProvider>,
  );

// AIV-P1-784, F107.
describe('Scenario: a person choosing between offered times', () => {
  it('reads "Waiting for a choice", not "To schedule" as well', () => {
    people({ i1: { state: 'waiting', until: '2099-12-09T06:00:00.000Z' } });
    expect(screen.getByText('Waiting for a choice')).toBeTruthy();
    expect(screen.queryByText('To schedule')).toBeNull();
    cleanup();
    // No times left: there is a time to give again.
    people({ i1: { state: 'allGone' } });
    expect(screen.getByText('To schedule')).toBeTruthy();
  });
});

describe('Scenario: nothing waits for a time (AIV-P1-786, F63)', () => {
  it('says nobody is waiting, never that everyone has a time', () => {
    const view = { untimed: [], waiting: [], timeZone: 'Asia/Dubai', onSelect: () => {} } as unknown as CalendarView;
    render(
      <IntlProvider {...intl}>
        <ToSchedule view={view} schedule={null} />
      </IntlProvider>,
    );
    expect(screen.getByText('Nobody is waiting for a time.')).toBeTruthy();
    expect(screen.queryByText('Everyone has a time.')).toBeNull();
  });
});

describe('An untimed interview of the viewer whose scorecard is due', () => {
  // SAFETY: mutation check: dropped the dueIds filter from the records groups -> this test failed (listed twice)
  it('is listed once, under "Scorecards due", not again as started without a booked time', () => {
    const mine = row('i1', 'Daniel Novak');
    const view = {
      untimed: [mine, row('i2', 'Sara Al Qahtani')],
      waiting: [mine],
      timeZone: 'Asia/Dubai',
      onSelect: () => {},
    } as unknown as CalendarView;
    render(
      <IntlProvider {...intl}>
        <ToSchedule view={view} schedule={null} />
      </IntlProvider>,
    );
    expect(screen.getAllByText('Daniel Novak')).toHaveLength(1);
    expect(screen.getAllByText('Sara Al Qahtani')).toHaveLength(1);
  });
});
