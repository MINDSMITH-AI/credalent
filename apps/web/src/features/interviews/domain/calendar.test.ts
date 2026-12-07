import { describe, expect, it } from 'vitest';
import { dayIn, parseCalendarParams, shiftDate, shownDays, toCalendarEntries } from './calendar.ts';
import type { InterviewRow } from './interviews.ts';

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
  meetingUrl: null,
  meetingTool: null,
  applicationId: 'a1',
  jobId: 'j1',
  panel: null,
  ownerJoin: null,
  ...over,
});
const params = (query: string) => parseCalendarParams(new URLSearchParams(query));

describe('toCalendarEntries', () => {
  it('puts a time near midnight on the right day in Asia/Dubai', () => {
    // 20:30 UTC on 19 Nov is 00:30 on 20 Nov in Dubai; 19:30 UTC is 23:30 on 19 Nov.
    const { entries } = toCalendarEntries(
      [
        row({ id: 'a', applicationId: 'a', scheduledAt: '2026-11-19T20:30:00.000Z' }),
        row({ id: 'b', applicationId: 'b', scheduledAt: '2026-11-19T19:30:00.000Z' }),
      ],
      'Asia/Dubai',
    );
    expect(entries.map((e) => [e.id, e.day])).toEqual([
      ['a', '2026-11-20'],
      ['b', '2026-11-19'],
    ]);
  });

  it('is 45 minutes long and sends a row with no time to "not scheduled yet"', () => {
    const { entries, unscheduled } = toCalendarEntries(
      [row({}), row({ id: 'h', applicationId: 'h', scheduledAt: null, status: 'to_schedule' })],
      'Asia/Dubai',
    );
    expect(entries).toHaveLength(1);
    expect(Date.parse(entries[0]?.end ?? '') - Date.parse(entries[0]?.start ?? '')).toBe(45 * 60_000);
    expect(unscheduled.map((r) => r.id)).toEqual(['h']);
  });

  it('ends a late interview at midnight in the workspace zone, so it is drawn once', () => {
    // 23:30 in Dubai.
    const { entries } = toCalendarEntries([row({ scheduledAt: '2026-11-19T19:30:00.000Z' })], 'Asia/Dubai');
    expect(entries[0]?.end).toBe('2026-11-19T20:00:00.000Z');
  });

  it('shows a round with several interviewers once, with the most pressing status', () => {
    const { entries } = toCalendarEntries(
      [
        row({ id: 'x', interviewer: 'Head of Engineering', status: 'completed' }),
        row({ id: 'y', interviewerUserId: 'u2', status: 'in_progress' }),
        row({ id: 'z', applicationId: 'other' }),
      ],
      'Asia/Dubai',
    );
    expect(entries).toHaveLength(2);
    expect(entries[0]?.rows.map((r) => r.id)).toEqual(['x', 'y']);
    expect(entries[0]?.status).toBe('in_progress');
  });
});

describe('parseCalendarParams', () => {
  it('reads the view, show and date', () => {
    expect(params('view=calendar&show=week&date=2026-11-16')).toEqual({
      calendar: true,
      show: 'week',
      date: '2026-11-16',
    });
  });

  it.each(['view=grid&show=year&date=tomorrow', 'show=&date=2026-13-45', 'date=2026-11-1', 'date=2026-02-31'])(
    'falls back to the list, the default show and today for %s',
    (query) => expect(params(query)).toEqual({ calendar: false, show: null, date: null }),
  );
});

describe('dates', () => {
  it('steps by a day, a week or a month', () => {
    expect(shiftDate('2026-11-16', 'day', 1)).toBe('2026-11-17');
    expect(shiftDate('2026-11-16', 'agenda', -1)).toBe('2026-11-09');
    expect(shiftDate('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(shiftDate('2026-01-15', 'month', -1)).toBe('2025-12-01');
  });

  it('shows a month without its neighbours, a week from Monday, or one day', () => {
    expect(shownDays('2026-11-18', 'month')).toEqual({ first: '2026-11-01', last: '2026-11-30' });
    expect(shownDays('2026-11-18', 'week')).toEqual({ first: '2026-11-16', last: '2026-11-22' });
    // A Sunday ends its week; the week crosses a month.
    expect(shownDays('2026-11-01', 'agenda')).toEqual({ first: '2026-10-26', last: '2026-11-01' });
    expect(shownDays('2026-11-18', 'day')).toEqual({ first: '2026-11-18', last: '2026-11-18' });
  });

  it("reads today in the workspace's zone", () => {
    expect(dayIn(new Date('2026-11-19T20:30:00Z'), 'Asia/Dubai')).toBe('2026-11-20');
  });
});
