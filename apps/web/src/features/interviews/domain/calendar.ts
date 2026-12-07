import { z } from 'zod';
import type { InterviewStatus } from '@credalent/interviews';
import type { InterviewRow } from './interviews.ts';

// AIV-P1-305: the Interviews page as a calendar. Pure: rows in, entries out; the library draws them.

/** An interview's fixed length today (AIV-P1-305): the module stores a start time only. */
export const INTERVIEW_MINUTES = 45;

export const SHOWS = ['month', 'week', 'day', 'agenda'] as const;
export type CalendarShow = (typeof SHOWS)[number];

/** What the URL holds, and nothing else: `?view=calendar&show=week&date=2026-11-16`. A bad value falls back. */
export type CalendarParams = { calendar: boolean; show: CalendarShow | null; date: string | null };
export function parseCalendarParams(params: { get(name: string): string | null }): CalendarParams {
  const show = z.enum(SHOWS).safeParse(params.get('show'));
  const date = z.iso.date().safeParse(params.get('date'));
  return {
    calendar: params.get('view') === 'calendar',
    show: show.success ? show.data : null,
    date: date.success ? date.data : null,
  };
}

/** One calendar entry: a round, with every interviewer's row (AIV-P1-281). */
export type CalendarEntry = {
  /** The first row's id; never put in a URL. */
  id: string;
  start: string;
  end: string;
  /** The day it falls on in the workspace time zone, YYYY-MM-DD. */
  day: string;
  status: InterviewStatus;
  rows: InterviewRow[];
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

/** Rows with a time become entries, one per round and time; rows with none wait in `unscheduled`. */
export function toCalendarEntries(rows: InterviewRow[], timeZone: string) {
  const entries = new Map<string, CalendarEntry>();
  const unscheduled: InterviewRow[] = [];
  for (const row of rows) {
    if (!row.scheduledAt) {
      unscheduled.push(row);
      continue;
    }
    const key = `${row.applicationId}|${row.round}|${row.scheduledAt}`;
    const start = new Date(row.scheduledAt);
    const day = dayIn(start, timeZone);
    let end = start.getTime() + INTERVIEW_MINUTES * 60_000;
    // Drawn to midnight at most, so one late interview is not two entries.
    while (dayIn(new Date(end - 1), timeZone) !== day) end -= 60_000;
    const entry = entries.get(key) ?? {
      id: row.id,
      start: start.toISOString(),
      end: new Date(end).toISOString(),
      day,
      status: row.status,
      rows: [],
    };
    entry.rows.push(row);
    if (PRIORITY.indexOf(row.status) < PRIORITY.indexOf(entry.status)) entry.status = row.status;
    entries.set(key, entry);
  }
  return { entries: [...entries.values()], unscheduled };
}

/** The date a step back (-1) or forward (1) shows: a day, a week or a month, as `show` says. */
export function shiftDate(date: string, show: CalendarShow, step: -1 | 1) {
  const at = new Date(`${date}T00:00:00Z`);
  if (show === 'month') {
    at.setUTCDate(1);
    at.setUTCMonth(at.getUTCMonth() + step);
  } else at.setUTCDate(at.getUTCDate() + step * (show === 'day' ? 1 : 7));
  return at.toISOString().slice(0, 10);
}

/** The first and last day on show: a month, a week from Monday (Week and Agenda) or one day. */
export function shownDays(date: string, show: CalendarShow) {
  const first = new Date(`${date}T00:00:00Z`);
  if (show === 'month') first.setUTCDate(1);
  else if (show !== 'day') first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const last = new Date(first);
  if (show === 'month') last.setUTCMonth(last.getUTCMonth() + 1, 0);
  else if (show !== 'day') last.setUTCDate(last.getUTCDate() + 6);
  return { first: first.toISOString().slice(0, 10), last: last.toISOString().slice(0, 10) };
}

/** The calendar's state and handlers: the controller hook builds it and the components only render it. */
export type CalendarView = {
  calendar: boolean;
  onCalendarChange: (calendar: boolean) => void;
  timeZone: string;
  /** False until the width is known: the grid waits, so a phone never flashes the week. */
  ready: boolean;
  show: CalendarShow;
  /** YYYY-MM-DD in `timeZone`. */
  date: string;
  /** The days on show, in words: "16–22 Nov 2026". */
  title: string;
  onShowChange: (show: CalendarShow) => void;
  onToday: () => void;
  onPrevious: () => void;
  onNext: () => void;
  entries: CalendarEntry[];
  unscheduled: InterviewRow[];
  /** No entry on the days on show. */
  empty: boolean;
  selected: CalendarEntry | null;
  onSelect: (id: string) => void;
  /** "+2" on a crowded time: the day, or from the day its Agenda, which has room for them all. */
  onMore: (at: Date) => void;
  onClose: () => void;
  /** Closes the panel, then opens an action's dialog once focus is back on the entry, so that dialog returns it there. */
  onLeave: (open: () => void) => void;
  /** Focus goes back to the entry the panel was opened from (WCAG 2.4.3). */
  onCloseFocus: (event: Event) => void;
};
