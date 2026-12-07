import { z } from 'zod';
import type { InterviewStatus } from '@credalent/interviews';
import type { InterviewRow } from './interviews.ts';

// AIV-P1-305: the Interviews page as a calendar. Pure: rows in, entries out; the library draws them.

/** An interview's fixed length today (AIV-P1-305): the module stores a start time only. */
export const INTERVIEW_MINUTES = 45;

export const SHOWS = ['month', 'week', 'day', 'agenda'] as const;
export type CalendarShow = (typeof SHOWS)[number];

const dayOnly = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)));

/** What the URL holds, and nothing else: `?view=calendar&show=week&date=2026-11-16`. A bad value falls back. */
export type CalendarParams = { calendar: boolean; show: CalendarShow | null; date: string | null };
export function parseCalendarParams(params: { get(name: string): string | null }): CalendarParams {
  const show = z.enum(SHOWS).safeParse(params.get('show'));
  const date = dayOnly.safeParse(params.get('date'));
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

// The most pressing status wins when a round's interviewers differ.
const PRIORITY: InterviewStatus[] = [
  'in_progress',
  'scorecard_due',
  'scheduled',
  'completed',
  'cancelled',
  'to_schedule',
];

const dayIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
export const todayIn = (timeZone: string, now: Date) => dayIn(now, timeZone);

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
    const entry = entries.get(key) ?? {
      id: row.id,
      start: start.toISOString(),
      end: new Date(start.getTime() + INTERVIEW_MINUTES * 60_000).toISOString(),
      day: dayIn(start, timeZone),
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

export type CalendarRange = { title: string; startDay: string; endDay: string };

/** The calendar's state and handlers: the controller hook builds it and the components only render it. */
export type CalendarView = {
  calendar: boolean;
  onCalendarChange: (calendar: boolean) => void;
  timeZone: string;
  /** False until the width is known: the grid waits, so a phone never flashes the week. */
  ready: boolean;
  show: CalendarShow;
  date: string;
  onShowChange: (show: CalendarShow) => void;
  onToday: () => void;
  onPrevious: () => void;
  onNext: () => void;
  entries: CalendarEntry[];
  unscheduled: InterviewRow[];
  range: CalendarRange | null;
  onRange: (range: CalendarRange) => void;
  /** Entries inside the days on show; null before the grid reports them. */
  inRange: number | null;
  selected: CalendarEntry | null;
  onSelect: (id: string, el: HTMLElement) => void;
  onClose: () => void;
  /** Focus goes back to the entry the panel was opened from (WCAG 2.4.3). */
  onCloseFocus: (event: Event) => void;
};
