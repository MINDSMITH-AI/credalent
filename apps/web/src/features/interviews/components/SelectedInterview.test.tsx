// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CalendarEntry, CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { SelectedInterview } from './SelectedInterview.tsx';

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

const show = (consent: InterviewRow['consent']) => {
  const entry = {
    id: 'i1',
    start: '2026-12-08T10:00:00.000Z',
    end: '2026-12-08T11:00:00.000Z',
    day: '2026-12-08',
    status: 'scheduled',
    look: 'scheduled',
    rows: [row(consent)],
  } as unknown as CalendarEntry;
  const view = {
    selected: entry,
    timeZone: 'Asia/Dubai',
    now: new Date('2026-12-08T08:00:00.000Z'),
  } as unknown as CalendarView;
  render(
    <IntlProvider {...intl}>
      <SelectedInterview view={view} schedule={null} />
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
