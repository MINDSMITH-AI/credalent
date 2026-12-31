import { effectiveStatus, scorecardDueDays, type InterviewStatus } from '@credalent/interviews';
import type { WorkWeek } from '@credalent/workspaces';
import { z } from 'zod';
import { isPublicHoliday } from './holidays.ts';
import type { InterviewRow } from './interviews.ts';
import { zonedParts, zonedToUtc } from './schedule.ts';

// AIV-P1-311: the Interviews page as the owner's calendar design draws it. Pure: rows and a clock in, what to draw out.

/** An interview's fixed length today (AIV-P1-305): the module stores a start time only. */
export const INTERVIEW_MINUTES = 45;
const LENGTH = INTERVIEW_MINUTES * 60_000;
/** How close two interviews of one interviewer may start: the interviews module's clash rule. */
const CLASH = 3_600_000;
const DAY = 86_400_000;

// shortcut: one working day and lunch for every workspace; make them workspace settings when a team asks. The working
// days are the workspace's work week (AIV-P1-354).
export const WORKDAY = { start: '08:00', end: '18:00' };
export const LUNCH = { start: '13:00', end: '14:00' };
/** The weekdays (0 is Sunday) each work week covers. */
const WORK_DAYS: Record<WorkWeek, number[]> = {
  mon_fri: [1, 2, 3, 4, 5],
  sun_thu: [0, 1, 2, 3, 4],
  seven: [0, 1, 2, 3, 4, 5, 6],
};
/** The weekday a week on show starts on: Monday for Monday to Friday, else Sunday. */
export const weekStart = (workWeek: WorkWeek) => (workWeek === 'mon_fri' ? 1 : 0);

export const SHOWS = ['day', 'week', 'month', 'list'] as const;
export type CalendarShow = (typeof SHOWS)[number];

/** What the URL holds, and nothing else: `?show=week&date=2026-11-16`. A bad value falls back to the default. */
export type CalendarParams = { show: CalendarShow | null; date: string | null };
export function parseCalendarParams(params: { get(name: string): string | null }): CalendarParams {
  const show = z.enum(SHOWS).safeParse(params.get('show'));
  const date = z.iso.date().safeParse(params.get('date'));
  return { show: show.success ? show.data : null, date: date.success ? date.data : null };
}

/** How an interview looks: its state in a colour, always with its icon and word (DESIGN.md). */
export const LOOKS = [
  'next',
  'today',
  'upcoming',
  'in_progress',
  'scorecard_due',
  'completed',
  'cancelled',
  // One interviewer's part in a round that goes on without them (AIV-P1-281).
  'withdrawn',
] as const satisfies readonly (InterviewStatus | 'next' | 'today' | 'upcoming' | 'withdrawn')[];
export type CalendarLook = (typeof LOOKS)[number];

/** One calendar entry: a round, with every interviewer's row (AIV-P1-281). */
export type CalendarEntry = {
  /** One of its rows' ids; never put in a URL. */
  id: string;
  start: string;
  end: string;
  /** The day it falls on in the workspace time zone, YYYY-MM-DD. */
  day: string;
  status: InterviewStatus;
  look: CalendarLook;
  /** The viewer's own part first (AIV-P1-314). */
  rows: InterviewRow[];
  /** Its scorecard is in before its start (AIV-P1-487): not "Completed" until the time has passed. */
  early: boolean;
};

/** The most pressing first: it wins when a round's interviewers differ, and shows first of several at one time. */
export const PRIORITY: InterviewStatus[] = [
  'in_progress',
  'scorecard_due',
  'scheduled',
  'completed',
  'cancelled',
  'to_schedule',
];

/** The day a moment falls on in `timeZone`, YYYY-MM-DD. */
export const dayIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/**
 * The rows as they stand at `now`: the page stays open while time passes, so a booked interview turns due, and tomorrow
 * becomes today, as the server would say it.
 */
export const atNow = (rows: InterviewRow[], now: Date, timeZone: string): InterviewRow[] =>
  rows.map((row) => {
    if (!row.scheduledAt) return row;
    const scheduledAt = new Date(row.scheduledAt);
    const { early: scored, ...rest } = row;
    // Scored before its time: it reads scheduled until the page's clock passes it, then completed (AIV-P1-487).
    if (scored) {
      const waiting = scheduledAt > now;
      return {
        ...rest,
        status: waiting ? 'scheduled' : 'completed',
        ...(waiting && { early: true as const }),
        today: dayIn(scheduledAt, timeZone) === dayIn(now, timeZone),
        dueDays: null,
      };
    }
    const status = effectiveStatus({ status: row.status, scheduledAt }, now);
    return {
      ...row,
      status,
      today: dayIn(scheduledAt, timeZone) === dayIn(now, timeZone),
      dueDays: status === 'scorecard_due' ? scorecardDueDays(scheduledAt, now, timeZone) : null,
    };
  });

/** Between its start and its end, and not finished: "Join" and the page's attention stay on it. */
export const isRunning = ({ status, start, end }: Omit<CalendarEntry, 'look'>, now: Date) =>
  (status === 'in_progress' || status === 'scorecard_due') && new Date(start) <= now && now < new Date(end);

const lookOf = (
  entry: Omit<CalendarEntry, 'look'>,
  next: string | undefined,
  now: Date,
  timeZone: string,
): CalendarLook => {
  // The server calls a scorecard due from the start time; the calendar says so once the interview is over.
  if (entry.early) return 'upcoming';
  if (isRunning(entry, now)) return 'in_progress';
  if (entry.status === 'scheduled' || entry.status === 'to_schedule')
    return entry.id === next ? 'next' : entry.day === dayIn(now, timeZone) ? 'today' : 'upcoming';
  return entry.rows.every((row) => row.withdrawn) ? 'withdrawn' : entry.status;
};

/** The viewer's own part in a round, while they take part in it. */
const isMine = (row: InterviewRow) => row.interviewer === null && row.status !== 'cancelled';

/** Rows with a time (`atNow`) become entries, one per round and time, soonest first; rows with none wait in `untimed`. */
export function toCalendarEntries(rows: InterviewRow[], timeZone: string, now: Date) {
  const found = new Map<string, Omit<CalendarEntry, 'look'>>();
  const untimed: InterviewRow[] = [];
  for (const row of rows) {
    if (!row.scheduledAt) {
      untimed.push(row);
      continue;
    }
    const key = `${row.applicationId}|${row.round}|${row.scheduledAt}`;
    const start = new Date(row.scheduledAt);
    const day = dayIn(start, timeZone);
    let end = start.getTime() + LENGTH;
    // Drawn to midnight at most, so one late interview is not two entries.
    while (dayIn(new Date(end - 1), timeZone) !== day) end -= 60_000;
    const entry = found.get(key) ?? {
      id: row.id,
      start: start.toISOString(),
      end: new Date(end).toISOString(),
      day,
      status: row.status,
      early: false,
      rows: [],
    };
    entry.rows.push(row);
    if (PRIORITY.indexOf(row.status) < PRIORITY.indexOf(entry.status)) entry.status = row.status;
    found.set(key, entry);
  }
  const timed = [...found.values()].toSorted((a, b) => a.start.localeCompare(b.start));
  for (const entry of timed) {
    // Every row of a round is scored before its time: the round's time has still to come (AIV-P1-487).
    entry.early = entry.rows.every((row) => row.early);
    entry.rows.sort((a, b) => Number(isMine(b)) - Number(isMine(a)));
  }
  const next = timed.find((entry) => entry.status === 'scheduled' && !entry.early)?.id;
  return {
    entries: timed.map((entry): CalendarEntry => ({
      ...entry,
      look: lookOf(entry, next, now, timeZone),
    })),
    untimed,
  };
}

/** What Up next is about: the interview under way that started last, or else the soonest still to come. */
export const upNext = (entries: CalendarEntry[], now: Date) =>
  entries.findLast((entry) => isRunning(entry, now)) ?? entries.find((entry) => entry.look === 'next') ?? null;

/** Interviews with no time, by job, each application once (its earliest round). */
export function byJob(rows: InterviewRow[]) {
  const jobs = new Map<string, { jobId: string; job: string; rows: InterviewRow[] }>();
  for (const row of rows.toSorted((a, b) => a.round - b.round)) {
    const group = jobs.get(row.jobId) ?? { jobId: row.jobId, job: row.job, rows: [] };
    if (!group.rows.some((other) => other.applicationId === row.applicationId)) group.rows.push(row);
    jobs.set(row.jobId, group);
  }
  return [...jobs.values()];
}

/** How long until an interview, in the largest whole unit that still says something. */
export function untilStart(start: string, now: Date): { unit: 'min' | 'hour' | 'day'; value: number } {
  const minutes = Math.max(1, Math.ceil((Date.parse(start) - now.getTime()) / 60_000));
  if (minutes < 60) return { unit: 'min', value: minutes };
  if (minutes < 24 * 60) return { unit: 'hour', value: Math.round(minutes / 60) };
  return { unit: 'day', value: Math.round(minutes / (24 * 60)) };
}

/** The date a step back (-1) or forward (1) shows: a day, a week or a month, as `show` says. */
export function shiftDate(date: string, show: CalendarShow, step: -1 | 1) {
  if (show !== 'month') return addDays(date, step * (show === 'day' ? 1 : 7));
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() + step);
  return at.toISOString().slice(0, 10);
}

/** The first and last day on show: a month, a week (from Monday, or Sunday for Sunday to Thursday and 7 days) or one day. */
export function shownDays(date: string, show: CalendarShow, workWeek: WorkWeek) {
  if (show === 'day') return { first: date, last: date };
  if (show === 'month') {
    const last = new Date(`${shiftDate(date, 'month', 1)}T00:00:00Z`);
    last.setUTCDate(0);
    return { first: `${date.slice(0, 7)}-01`, last: last.toISOString().slice(0, 10) };
  }
  const first = addDays(date, -((weekday(date) - weekStart(workWeek) + 7) % 7));
  return { first, last: addDays(first, 6) };
}

/**
 * The days and hours the grid draws: the work week's days, 08:00 to 18:00, and as much more as holds every interview on
 * show. A day outside the work week is hidden only in Week, and only while it holds none; one that holds an interview
 * is drawn and listed in `outsideDays`, so the grid can say so. `first` and `last` are the days drawn.
 */
export function gridOf(
  date: string,
  show: CalendarShow,
  entries: CalendarEntry[],
  timeZone: string,
  workWeek: WorkWeek,
  today = '',
) {
  const days = shownDays(date, show, workWeek);
  const shown = entries.filter(({ day }) => day >= days.first && day <= days.last);
  // SAFETY: an interview is a record and is never hidden: its day and its hours are drawn whenever it holds one.
  const offDays = show === 'week' ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !WORK_DAYS[workWeek].includes(d)) : [];
  // Today is always drawn, even on a day off, so "Today" never shows a week without it (AIV-P1-487).
  const onShow = (day: string, off: number) => weekday(day) === off && day >= days.first && day <= days.last;
  const hiddenDays = offDays.filter((off) => !shown.some(({ day }) => weekday(day) === off) && !onShow(today, off));
  const outsideDays = offDays.filter((off) => !hiddenDays.includes(off));
  let last = days.last;
  while (hiddenDays.includes(weekday(last))) last = addDays(last, -1);
  const hour = (iso: string) => zonedParts(iso, timeZone).time;
  const early = shown.map(({ start }) => `${hour(start).slice(0, 2)}:00`);
  const late = shown.map(({ end }) => {
    const [hours = '', minutes] = hour(end).split(':');
    if (hours === '00') return '24:00';
    return minutes === '00' ? `${hours}:00` : `${String(Number(hours) + 1).padStart(2, '0')}:00`;
  });
  return {
    first: days.first,
    last,
    hiddenDays,
    outsideDays,
    // A state must stay readable in a narrow day: how many stand side by side before "+1" leads on.
    stack: show === 'day' ? 4 : show === 'month' ? Infinity : hiddenDays.length >= 2 ? 2 : 1,
    start: [WORKDAY.start, ...early].toSorted()[0] ?? WORKDAY.start,
    end: [WORKDAY.end, ...late].toSorted().at(-1) ?? WORKDAY.end,
    shown,
  };
}

/** A time offered for an interview; `client`: one the client said suits them (AIV-P1-282). */
export type Suggestion = { start: string; client: string | null };

/** The starts tried on a day, in this order, so three days are not all offered at 08:00. */
const STARTS = ['10:00', '14:00', '09:00', '11:00', '15:00', '16:00', '12:00', '17:00', '08:00'];
const SUGGESTIONS = 3;
/** Days ahead looked at. */
const HORIZON = 28;

/**
 * Up to three times for an interview with none, from the interviews in Credalent only: on a working day that is no
 * public holiday, in working hours, outside lunch, still to come, and with no other interview of its interviewer (or of the hiring owner who said
 * they will join) within the hour. The client's own times come first, then one a day from tomorrow. It books nothing.
 */
export function suggestTimes(
  row: InterviewRow,
  rows: InterviewRow[],
  now: Date,
  timeZone: string,
  workWeek: WorkWeek,
): Suggestion[] {
  const people = [row.interviewerUserId, row.ownerJoin?.userId];
  const busy = rows
    .filter((r) => (r.status === 'scheduled' || r.status === 'in_progress') && people.includes(r.interviewerUserId))
    .flatMap((r) => (r.scheduledAt ? [Date.parse(r.scheduledAt)] : []));
  const free = (at: Date) => {
    const { date, time } = zonedParts(at.toISOString(), timeZone);
    const ends = zonedParts(new Date(at.getTime() + LENGTH).toISOString(), timeZone).time;
    return (
      at > now &&
      WORK_DAYS[workWeek].includes(weekday(date)) &&
      !isPublicHoliday(date, timeZone) &&
      time >= WORKDAY.start &&
      time < WORKDAY.end &&
      ends <= WORKDAY.end &&
      (ends <= LUNCH.start || time >= LUNCH.end) &&
      busy.every((other) => Math.abs(other - at.getTime()) >= CLASH)
    );
  };
  const client = row.ownerJoin?.client ?? null;
  const offered = (row.ownerJoin?.times ?? []).flatMap(({ start, end }) => {
    for (let at = Date.parse(start); at + LENGTH <= Date.parse(end); at += 30 * 60_000)
      if (free(new Date(at))) return [new Date(at).toISOString()];
    return [];
  });
  const found: Suggestion[] = [...new Set(offered)].toSorted().map((start) => ({ start, client }));
  const today = dayIn(now, timeZone);
  for (let ahead = 1; ahead <= HORIZON && found.length < SUGGESTIONS; ahead++) {
    const day = addDays(today, ahead);
    if (found.some(({ start }) => dayIn(new Date(start), timeZone) === day)) continue;
    const at = STARTS.map((time) => zonedToUtc(day, time, timeZone)).find((each) => each && free(each));
    if (at) found.push({ start: at.toISOString(), client: null });
  }
  return found.slice(0, SUGGESTIONS);
}

/** The interviews that share any of the interview length from `start`. */
const during = (start: string, entries: CalendarEntry[]) => {
  const at = Date.parse(start);
  return entries.filter((e) => Date.parse(e.start) < at + LENGTH && at < Date.parse(e.end));
};

/** Drawn beside a "+1": at some moment of it more interviews run than the calendar stands side by side. */
export const isCrowded = ({ start }: CalendarEntry, entries: CalendarEntry[], stack: number) => {
  const near = during(start, entries);
  return near.some((a) => near.filter((b) => b.start <= a.start && a.start < b.end).length > stack);
};

/**
 * The suggested times the calendar has room for: one at a time already full of interviews stays in the list only, so it
 * never takes an interview's place or counts in its "+1".
 */
export const drawnTimes = (times: Suggestion[], entries: CalendarEntry[], stack: number) =>
  times.filter(({ start }) => during(start, entries).length < stack);

/** A time picked on the calendar; `time` is empty when only the day is known (Month). */
export type PickedTime = { date: string; time: string };

/** The calendar's state and handlers: the controller hook builds it and the components only render it. */
export type CalendarView = {
  timeZone: string;
  now: Date;
  /** False until the width and the browser's clock are known: the body waits, so a phone never flashes the week. */
  ready: boolean;
  show: CalendarShow;
  /** YYYY-MM-DD in `timeZone`. */
  date: string;
  grid: ReturnType<typeof gridOf>;
  /** The weekday a week starts on: 1 (Monday) for Monday to Friday, else 0 (Sunday). */
  firstDay: 0 | 1;
  onShowChange: (show: CalendarShow) => void;
  onToday: () => void;
  onPrevious: () => void;
  onNext: () => void;
  entries: CalendarEntry[];
  /** The interview under way, until its end (the last to start of several), or else the soonest booked one still to come. */
  next: CalendarEntry | null;
  /** Interviews that are over and whose scorecard is due, oldest first. */
  due: CalendarEntry[];
  /** The viewer's scorecards to fill in (`scorecardDue`): "Waiting on you" lists them and the summary counts them. */
  waiting: InterviewRow[];
  /** Interviews in the week on show, not counting cancelled ones; `weekIsThis` when that week holds today. */
  thisWeek: number;
  weekIsThis: boolean;
  /** The first day of the week on show, YYYY-MM-DD. */
  weekFirst: string;
  /** Interviews with no time, by status: still to schedule, and those held without one. */
  untimed: InterviewRow[];
  selected: CalendarEntry | null;
  /** The entry a person chose, as against the one shown until they do: what the page says aloud. */
  chosen: CalendarEntry | null;
  onSelect: (id: string) => void;
  /** Selects an entry and shows its day. */
  onGoTo: (entry: CalendarEntry) => void;
  /** "+2" on a crowded time: the day, or from the day the list, which has room for them all. */
  onMore: (at: Date) => void;
  /** The interview "Find a time" is open for, what it suggests, and which of those the calendar draws. */
  finding: { row: InterviewRow; times: Suggestion[]; drawn: Suggestion[] } | null;
  onFind: (row: InterviewRow) => void;
  /** The interview just booked, marked "New". */
  bookedId: string | null;
  /** The Schedule dialog saved a time: the entry is selected and its day shown. */
  onSaved: (saved: { interviewId: string; scheduledAt: string; moved: boolean }) => void;
};
