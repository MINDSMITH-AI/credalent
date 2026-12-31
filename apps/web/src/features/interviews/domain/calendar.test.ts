import { describe, expect, it } from 'vitest';
import {
  atNow,
  byJob,
  dayIn,
  drawnTimes,
  gridOf,
  isCrowded,
  isRunning,
  parseCalendarParams,
  shiftDate,
  shownDays,
  suggestTimes,
  toCalendarEntries,
  untilStart,
  upNext,
} from './calendar.ts';
import type { InterviewRow } from './interviews.ts';

const ZONE = 'Asia/Dubai';
const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a';
const RAMI = '0190d4a2-0000-7000-8000-0000000011aa';
/** Monday 16 Nov 2026 at 09:40 in Dubai. */
const NOW = new Date('2026-11-16T05:40:00.000Z');
/** A time in Dubai on a day of Nov 2026. */
const at = (day: number, time: string) =>
  new Date(`2026-11-${String(day).padStart(2, '0')}T${time}:00+04:00`).toISOString();

const row = (over: Partial<InterviewRow>): InterviewRow => ({
  id: 'i1',
  candidate: 'Priya Nair',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  interviewer: null,
  interviewerUserId: AYESHA,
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
  candidateId: 'c1',
  moved: false,
  withdrawn: false,
  plannedAt: '2026-11-10T08:00:00.000Z',
  match: null,
  client: null,
  ...over,
});
/** A row of its own application, at a time or with none. */
const person = (id: string, scheduledAt: string | null, over: Partial<InterviewRow> = {}) =>
  row({ id, applicationId: id, candidateId: id, scheduledAt, ...(!scheduledAt && { status: 'to_schedule' }), ...over });
const entriesOf = (rows: InterviewRow[]) => toCalendarEntries(atNow(rows, NOW, ZONE), ZONE, NOW);
/** The order of a round's rows, the viewer's own read after a colleague's. */
const roundOrder = (mine: Partial<InterviewRow>) =>
  entriesOf([
    row({ id: 'rami', interviewer: 'Rami Panel', interviewerUserId: RAMI, scheduledAt: at(17, '10:00') }),
    row({ id: 'mine', scheduledAt: at(17, '10:00'), ...mine }),
  ]).entries.map((e) => e.rows.map(({ id }) => id));
const grid = (rows: InterviewRow[], show: 'week' | 'day' | 'month' = 'week') =>
  gridOf('2026-11-18', show, entriesOf(rows).entries, ZONE, 'mon_fri');
const weekGrid = (workWeek: Parameters<typeof gridOf>[4], rows: InterviewRow[] = []) =>
  gridOf('2026-11-18', 'week', entriesOf(rows).entries, ZONE, workWeek);
const offered = (start: string, end: string) => ({ start, end });
const params = (query: string) => parseCalendarParams(new URLSearchParams(query));

describe('toCalendarEntries', () => {
  it('puts a time near midnight on the right day in Asia/Dubai', () => {
    // 20:30 UTC on 19 Nov is 00:30 on 20 Nov in Dubai; 19:30 UTC is 23:30 on 19 Nov.
    const { entries } = entriesOf([person('a', '2026-11-19T20:30:00.000Z'), person('b', '2026-11-19T19:30:00.000Z')]);
    expect(entries.map((e) => [e.id, e.day])).toEqual([
      ['b', '2026-11-19'],
      ['a', '2026-11-20'],
    ]);
  });

  it('is 45 minutes long, ends at midnight at most, and keeps a row with no time apart', () => {
    const { entries, untimed } = entriesOf([
      person('a', at(19, '10:00')),
      person('b', at(19, '23:30')),
      person('h', null),
    ]);
    expect(entries.map((e) => Date.parse(e.end) - Date.parse(e.start))).toEqual([45 * 60_000, 30 * 60_000]);
    expect(untimed.map((r) => r.id)).toEqual(['h']);
  });

  it('shows a round with several interviewers once, with the most pressing status', () => {
    const { entries } = entriesOf([
      row({ id: 'x', interviewer: 'Head of Engineering', status: 'completed' }),
      row({ id: 'y', interviewerUserId: 'u2', status: 'in_progress' }),
      row({ id: 'z', applicationId: 'other' }),
    ]);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.rows.map((r) => r.id)).toEqual(['y', 'x']);
    expect(entries[0]?.status).toBe('in_progress');
  });

  it('gives each state its look: next, today, upcoming, due once its time has passed, done, cancelled', () => {
    const { entries } = entriesOf([
      person('later', at(16, '14:00')),
      person('arjun', at(18, '13:00')),
      person('daniel', at(16, '08:30')),
      person('priya', at(16, '10:00')),
      person('sara', at(10, '10:00'), { status: 'completed' }),
      person('hessa', at(19, '10:00'), { status: 'cancelled' }),
      person('karim', at(16, '09:00'), { status: 'in_progress' }),
    ]);
    expect(Object.fromEntries(entries.map((e) => [e.id, e.look]))).toEqual({
      sara: 'completed',
      daniel: 'scorecard_due',
      karim: 'in_progress',
      priya: 'next',
      later: 'today',
      arjun: 'upcoming',
      hessa: 'cancelled',
    });
  });
});

it('atNow says what the server would: today and the days a scorecard is due', () => {
  const [daniel, priya] = atNow([person('d', at(14, '10:00')), person('p', at(16, '10:00'))], NOW, ZONE);
  expect(daniel).toMatchObject({ status: 'scorecard_due', today: false, dueDays: 2 });
  expect(priya).toMatchObject({ status: 'scheduled', today: true, dueDays: null });
});

it('byJob groups by job and shows an application once', () => {
  const groups = byJob([
    person('a2', null, { applicationId: 'a', round: 2 }),
    person('a', null),
    person('b', null),
    person('c', null, { jobId: 'j2', job: 'Product Manager' }),
  ]);
  expect(groups.map(({ job, rows }) => [job, rows.map((r) => r.id)])).toEqual([
    ['Senior AI Engineer', ['a', 'b']],
    ['Product Manager', ['c']],
  ]);
});

it.each([
  [at(16, '10:00'), { unit: 'min', value: 20 }],
  ['2026-11-16T05:40:10.000Z', { unit: 'min', value: 1 }],
  [at(16, '14:00'), { unit: 'hour', value: 4 }],
  [at(18, '13:00'), { unit: 'day', value: 2 }],
])('untilStart of %s is %o', (start, until) => expect(untilStart(start, NOW)).toEqual(until));

describe('gridOf', () => {
  it('draws Monday to Friday, 08:00 to 18:00', () => {
    expect(grid([person('a', at(18, '17:15'))])).toMatchObject({
      first: '2026-11-16',
      last: '2026-11-20',
      hiddenDays: [0, 6],
      start: '08:00',
      end: '18:00',
    });
  });

  // SAFETY: mutation check: hiddenDays always the weekend -> this test failed (Saturday hidden with an interview on it)
  it('grows for a Saturday at 19:00, an early and a midnight interview, and never hides one', () => {
    expect(grid([person('a', at(21, '19:00'))])).toMatchObject({ last: '2026-11-21', hiddenDays: [0], end: '20:00' });
    expect(grid([person('a', at(22, '06:30'))])).toMatchObject({ last: '2026-11-22', hiddenDays: [6], start: '06:00' });
    expect(grid([person('a', at(17, '23:30'))])).toMatchObject({ hiddenDays: [0, 6], end: '24:00' });
    // Another week's interview changes nothing here.
    expect(grid([person('a', at(28, '19:00'))])).toMatchObject({ hiddenDays: [0, 6], end: '18:00', shown: [] });
  });

  // AIV-P1-354. Dates: Sun 15, Mon 16, Wed 18, Fri 20, Sat 21 Nov 2026.

  it.each([
    ['mon_fri', '2026-11-16', '2026-11-20', [0, 6]],
    ['sun_thu', '2026-11-15', '2026-11-19', [5, 6]],
    ['seven', '2026-11-15', '2026-11-21', []],
  ] as const)('Scenario Outline: the week "%s" draws %s to %s', (week, first, last, hiddenDays) => {
    expect(weekGrid(week)).toMatchObject({ first, last, hiddenDays, outsideDays: [] });
  });

  // SAFETY: mutation check: hiddenDays ignored the interviews on show -> this test failed (a Friday interview hidden in Sun to Thu)
  it('Scenario: an interview outside the work week is drawn and marked, never hidden or dropped from the count', () => {
    const friday = person('a', at(20, '10:00'));
    const sunday = person('b', at(15, '10:00'));
    const nextSunday = person('c', at(22, '10:00'));
    expect(weekGrid('sun_thu', [friday])).toMatchObject({ last: '2026-11-20', hiddenDays: [6], outsideDays: [5] });
    expect(weekGrid('mon_fri', [nextSunday])).toMatchObject({ last: '2026-11-22', hiddenDays: [6], outsideDays: [0] });
    // Sun to Thu starts its week on Sunday, so the Sunday interview is a work day, and the count sees Friday.
    expect(weekGrid('sun_thu', [sunday])).toMatchObject({ first: '2026-11-15', outsideDays: [] });
    expect(shownDays('2026-11-18', 'week', 'sun_thu')).toEqual({ first: '2026-11-15', last: '2026-11-21' });
    expect(shownDays('2026-11-15', 'week', 'seven')).toEqual({ first: '2026-11-15', last: '2026-11-21' });
    expect(shownDays('2026-11-15', 'week', 'mon_fri')).toEqual({ first: '2026-11-09', last: '2026-11-15' });
  });

  // AIV-P1-487
  // SAFETY: mutation check: dropped the `today` exception from hiddenDays -> this test failed (Saturday was not drawn)
  it('Scenario: today is always a column, even on a day off, and a weekend interview is never hidden', () => {
    // Saturday 21 Nov, work week Monday to Friday: "Today" shows the week with Saturday on it.
    expect(gridOf('2026-11-21', 'week', [], ZONE, 'mon_fri', '2026-11-21')).toMatchObject({
      first: '2026-11-16',
      last: '2026-11-21',
      hiddenDays: [0],
      outsideDays: [6],
    });
    expect(gridOf('2026-11-21', 'week', [], ZONE, 'mon_fri').hiddenDays).toEqual([0, 6]);
    // An intro on Sunday 22 Nov is drawn in the week that holds it.
    expect(weekGrid('mon_fri', [person('a', at(22, '10:00'))])).toMatchObject({ outsideDays: [0] });
  });

  it('hides no day in Day and Month', () => {
    expect(gridOf('2026-11-21', 'day', [], ZONE, 'mon_fri').hiddenDays).toEqual([]);
    expect(grid([], 'month').hiddenDays).toEqual([]);
  });
});

describe('suggestTimes', () => {
  const huda = person('huda', null);
  it('offers days of the work week only: Sunday for Sun to Thu, never for Mon to Fri', () => {
    const thursday = new Date('2026-11-19T05:40:00.000Z');
    const days = (week: 'mon_fri' | 'sun_thu') =>
      suggestTimes(huda, [huda], thursday, ZONE, week).map(({ start }) => dayIn(new Date(start), ZONE));
    expect(days('sun_thu')).toEqual(['2026-11-22', '2026-11-23', '2026-11-24']);
    expect(days('mon_fri')).toEqual(['2026-11-20', '2026-11-23', '2026-11-24']);
  });

  const times = (rows: InterviewRow[] = [], who = huda, now = NOW) =>
    suggestTimes(who, [who, ...rows], now, ZONE, 'mon_fri').map(({ start, client }) =>
      client ? [start, client] : start,
    );

  it('offers one time a day from tomorrow, at most three', () => {
    expect(times()).toEqual([at(17, '10:00'), at(18, '10:00'), at(19, '10:00')]);
  });

  it('skips the weekend and, when every start of a day clashes, the day', () => {
    // Thursday 19 Nov: Friday, then Monday and Tuesday.
    expect(times([], huda, new Date(at(19, '12:00')))).toEqual([at(20, '10:00'), at(23, '10:00'), at(24, '10:00')]);
    const full = ['08:00', '09:30', '11:00', '12:30', '14:00', '15:30', '17:00'].map((t, i) =>
      person(`f${i}`, at(17, t)),
    );
    expect(times(full)[0]).toBe(at(18, '10:00'));
  });

  it('Scenario: a public holiday is not suggested, in a UAE workspace only (F25)', () => {
    // Thursday 31 Dec 2026, 09:40 in Dubai; Friday 1 January 2027 is New Year's Day.
    const eve = new Date('2026-12-31T05:40:00.000Z');
    const days = (zone: string, who = huda) =>
      suggestTimes(who, [who], eve, zone, 'mon_fri').map(({ start }) => dayIn(new Date(start), zone));
    expect(days(ZONE)).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
    expect(days('Asia/Riyadh')).toEqual(['2027-01-01', '2027-01-04', '2027-01-05']);
    // Nor when the client offered that day.
    const start = '2027-01-01T06:00:00.000Z';
    const joined = person('huda', null, {
      ownerJoin: { client: 'Falcon Pay', userId: RAMI, times: [offered(start, '2027-01-01T08:00:00.000Z')] },
    });
    expect(days(ZONE, joined)).not.toContain('2027-01-01');
  });

  // SAFETY: mutation check: the busy check dropped from suggestTimes -> this test failed (10:00 offered on a clash)
  it("leaves out a time within the hour of the interviewer's other interview, and only theirs", () => {
    expect(times([person('x', at(17, '10:30'))])[0]).toBe(at(17, '14:00'));
    expect(times([person('x', at(17, '10:30'), { interviewerUserId: RAMI })])[0]).toBe(at(17, '10:00'));
    expect(times([person('x', at(17, '10:30'), { status: 'cancelled' })])[0]).toBe(at(17, '10:00'));
  });

  it("puts the client's own times first, inside working hours, outside lunch and still to come", () => {
    const joined = person('huda', null, {
      ownerJoin: {
        client: 'Falcon Pay',
        userId: RAMI,
        times: [
          offered(at(21, '10:00'), at(21, '12:00')), // Saturday
          offered(at(16, '08:00'), at(16, '09:30')), // past
          offered(at(19, '12:30'), at(19, '15:00')), // over lunch: 14:00
        ],
      },
    });
    expect(times([], joined)).toEqual([[at(19, '14:00'), 'Falcon Pay'], at(17, '10:00'), at(18, '10:00')]);
    // The hiring owner who will join must be free too.
    expect(times([person('x', at(19, '14:00'), { interviewerUserId: RAMI })], joined)[0]).toBe(at(17, '10:00'));
  });
});

describe('parseCalendarParams', () => {
  it('reads the view and date', () =>
    expect(params('show=week&date=2026-11-16')).toEqual({ show: 'week', date: '2026-11-16' }));

  // `view=calendar&show=agenda` is an address of the first calendar (AIV-P1-305).
  it.each(['view=calendar&show=agenda&date=tomorrow', 'show=&date=2026-13-45', 'date=2026-11-1', 'date=2026-02-31'])(
    'falls back to the default view and today for %s',
    (query) => expect(params(query)).toEqual({ show: null, date: null }),
  );
});

describe('a scorecard in before the interview (AIV-P1-487)', () => {
  it('is not "Completed" until its time has passed', () => {
    // The module says scheduled with `early`; the calendar never calls it Completed, nor "Next", until its time has passed.
    const early = entriesOf([person('a', at(20, '10:00'), { early: true })]).entries[0];
    expect(early).toMatchObject({ status: 'scheduled', look: 'upcoming', early: true });
    const held = entriesOf([person('b', at(14, '10:00'), { early: true })]).entries[0];
    expect(held).toMatchObject({ status: 'completed', look: 'completed', early: false });
    expect(entriesOf([person('c', at(20, '10:00'))]).entries[0]?.early).toBe(false);
    const both = [person('d', at(20, '10:00'), { early: true }), person('e', at(21, '10:00'))];
    expect(entriesOf(both).entries.map((e) => e.look)).toEqual(['upcoming', 'next']);
  });
});

describe('dates', () => {
  it('steps by a day, a week or a month', () => {
    expect(shiftDate('2026-11-16', 'day', 1)).toBe('2026-11-17');
    expect(shiftDate('2026-11-16', 'week', -1)).toBe('2026-11-09');
    expect(shiftDate('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(shiftDate('2026-01-15', 'month', -1)).toBe('2025-12-01');
  });

  it('shows a month without its neighbours, a week from Monday, or one day', () => {
    expect(shownDays('2026-11-18', 'month', 'mon_fri')).toEqual({ first: '2026-11-01', last: '2026-11-30' });
    expect(shownDays('2026-11-18', 'week', 'mon_fri')).toEqual({ first: '2026-11-16', last: '2026-11-22' });
    // A Sunday ends its week; the week crosses a month.
    expect(shownDays('2026-11-01', 'week', 'mon_fri')).toEqual({ first: '2026-10-26', last: '2026-11-01' });
    expect(shownDays('2026-11-18', 'day', 'mon_fri')).toEqual({ first: '2026-11-18', last: '2026-11-18' });
  });

  it("reads today in the workspace's zone", () => {
    expect(dayIn(new Date('2026-11-19T20:30:00Z'), ZONE)).toBe('2026-11-20');
  });
});

describe('a page left open, and a crowded time', () => {
  it('isRunning from the start until the end, unless its scorecard is in', () => {
    const [entry] = entriesOf([person('p', at(16, '09:20'))]).entries;
    if (!entry) throw new Error('no entry');
    const running = (time: string, over = {}) => isRunning({ ...entry, ...over }, new Date(at(16, time)));
    expect([running('09:19'), running('09:20'), running('10:04'), running('10:05')]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(running('09:30', { status: 'completed' })).toBe(false);
  });

  // SAFETY: mutation check: upNext only before the start (the running entries left out) -> this test failed
  it('reads "In progress" until its end, then due; of two under way, Up next is the one that started last', () => {
    const rows = [person('a', at(16, '09:10')), person('b', at(16, '09:30')), person('c', at(16, '11:00'))];
    const looks = (time: string) => {
      const now = new Date(at(16, time));
      const { entries } = toCalendarEntries(atNow(rows, now, ZONE), ZONE, now);
      return [...entries.map((entry) => entry.look), upNext(entries, now)?.id];
    };
    expect(looks('09:40')).toEqual(['in_progress', 'in_progress', 'next', 'b']);
    expect(looks('10:00')).toEqual(['scorecard_due', 'in_progress', 'next', 'b']);
    expect(looks('10:15')).toEqual(['scorecard_due', 'scorecard_due', 'next', 'c']);
  });

  // SAFETY: mutation check: drawnTimes returns every time -> this test failed (a full time drawn)
  it('draws a suggested time only where an interview does not need the place', () => {
    const times = [at(17, '10:00'), at(18, '10:00')].map((start) => ({ start, client: null }));
    const { entries } = entriesOf([
      person('a', at(17, '10:15')),
      person('b', at(17, '09:30')),
      person('c', at(18, '10:45')),
    ]);
    const drawn = (stack: number) => drawnTimes(times, entries, stack).map(({ start }) => start);
    expect(drawn(2)).toEqual([at(18, '10:00')]);
    expect(drawn(3)).toHaveLength(2);
  });

  it('a crowded hour has more interviews at one time than stand side by side', () => {
    const { entries } = entriesOf([
      person('maria', at(17, '10:00')),
      person('karim', at(17, '10:00')),
      person('tarek', at(17, '10:30')),
      person('alone', at(17, '14:00')),
    ]);
    const crowded = (stack: number) => entries.filter((e) => isCrowded(e, entries, stack)).map((e) => e.id);
    expect(crowded(2)).toEqual(['maria', 'karim', 'tarek']);
    expect(crowded(3)).toEqual([]);
    // 10:30 meets both others, but never at one moment: no "+1", so its time stays.
    const chain = entriesOf(['10:00', '10:30', '11:00'].map((time) => person(time, at(17, time)))).entries;
    expect(chain.filter((e) => isCrowded(e, chain, 2))).toEqual([]);
  });

  it('puts your own part of a round first, unless you are not taking part', () => {
    expect(roundOrder({})).toEqual([['mine', 'rami']]);
    expect(roundOrder({ status: 'cancelled', withdrawn: true })).toEqual([['rami', 'mine']]);
  });

  it("an interviewer's cancelled part of a round that goes on is not a cancelled interview", () => {
    const looks = entriesOf([
      person('part', at(17, '10:00'), { status: 'cancelled', withdrawn: true }),
      person('off', at(18, '10:00'), { status: 'cancelled' }),
    ]).entries.map((entry) => entry.look);
    expect(looks).toEqual(['withdrawn', 'cancelled']);
  });
});
