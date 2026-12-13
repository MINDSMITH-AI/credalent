import { useTimeZone } from '@credalent/i18n/react';
import type { WorkWeek } from '@credalent/workspaces';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, useSyncExternalStore } from 'react';
import {
  dayIn,
  drawnTimes,
  gridOf,
  parseCalendarParams,
  shiftDate,
  shownDays,
  suggestTimes,
  weekStart,
  toCalendarEntries,
  upNext,
  type CalendarParams,
  type CalendarView,
} from '../domain/calendar.ts';
import { scorecardDue, type InterviewRow } from '../domain/interviews.ts';
import { focusSelected, replaceCalendarInUrl } from '../services/calendarPage.ts';

const phone = '(max-width: 639px)';
const isNarrow = () => window.matchMedia(phone).matches;
const onNarrowChange = (listener: () => void) => {
  const query = window.matchMedia(phone);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/**
 * The Interviews page's calendar (AIV-P1-311). The URL holds the view and the date and nothing else; the chosen
 * interview is state here, never a URL value (AGENTS.md 1.2). The rows are the list's own, so the calendar shows no more
 * than the list. `clock` is `useNow`'s.
 */
export function useInterviewCalendarController(
  rows: InterviewRow[],
  clock: { now: Date; live: boolean },
  workWeek: WorkWeek,
  viewerId: string,
): CalendarView & {
  /** After a saved time, focus goes to "Selected", which shows it: what opened the dialog may be gone (WCAG 2.4.3). */
  onDialogClosed: (event: Event) => void;
} {
  const timeZone = useTimeZone();
  const { now } = clock;
  const params = parseCalendarParams(useSearchParams());
  // Null on the server and the first paint, then the phone width, so a phone never flashes the week.
  const narrow = useSyncExternalStore(onNarrowChange, isNarrow, () => null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [findingId, setFindingId] = useState<string | null>(null);
  const [bookedId, setBookedId] = useState<string | null>(null);
  const saved = useRef(false);

  const { entries, untimed } = toCalendarEntries(rows, timeZone, now);
  const today = dayIn(now, timeZone);
  const shown = ({ show, date }: CalendarParams) => ({
    show: show ?? (narrow ? ('list' as const) : ('week' as const)),
    date: date ?? today,
  });
  const { show, date } = shown(params);
  const step = (by: -1 | 1) =>
    replaceCalendarInUrl((before) => {
      const from = shown(before);
      // The address holds the first day shown, so a week steps from its first day (AIV-P1-487).
      const base = from.show === 'week' ? shownDays(from.date, 'week', workWeek).first : from.date;
      return { show: from.show, date: shiftDate(base, from.show, by) };
    });
  /** Shows `day` when it is not on show: in the list every interview already is. */
  const reveal = (day: string) =>
    replaceCalendarInUrl((before) => {
      const from = shown(before);
      const days = shownDays(from.date, from.show, workWeek);
      return from.show === 'list' || (day >= days.first && day <= days.last) ? {} : { date: day };
    });

  const next = upNext(entries, now);
  const chosen = entries.find((entry) => entry.rows.some((row) => row.id === selectedId)) ?? null;
  const grid = gridOf(date, show, entries, timeZone, workWeek, today);
  const times = (row: InterviewRow) => suggestTimes(row, rows, now, timeZone, workWeek);
  const due = entries.filter((entry) => entry.look === 'scorecard_due');
  // The header counts the week on show, not always today's (AIV-P1-487).
  const week = shownDays(date, 'week', workWeek);
  const finding = untimed.find((row) => row.id === findingId && row.status === 'to_schedule');
  return {
    timeZone,
    now,
    ready: narrow !== null && clock.live,
    narrow: narrow === true,
    show,
    date,
    grid,
    firstDay: weekStart(workWeek),
    onShowChange: (value) => replaceCalendarInUrl(() => ({ show: value })),
    // The address holds the first day shown (AIV-P1-487): a week is the one holding today.
    onToday: () =>
      replaceCalendarInUrl((before) => ({
        date: shown(before).show === 'week' ? shownDays(today, 'week', workWeek).first : today,
      })),
    onPrevious: () => step(-1),
    onNext: () => step(1),
    entries,
    next,
    due,
    // Over and unsigned, as the calendar reads it (the server says "due" from the start, which is "Up next" until the end),
    // plus the viewer's started interviews with no time at all (AIV-P1-489).
    waiting: [
      ...due.flatMap((entry) => entry.rows.filter((row) => row.status === 'scorecard_due')),
      ...untimed.filter((row) => scorecardDue(row, viewerId)),
    ],
    weekIsThis: week.first <= today && today <= week.last,
    weekFirst: week.first,
    thisWeek: entries.filter(({ day, status }) => day >= week.first && day <= week.last && status !== 'cancelled')
      .length,
    untimed,
    selected: chosen ?? next ?? due[0] ?? null,
    chosen,
    onSelect: setSelectedId,
    onGoTo: (entry) => {
      setSelectedId(entry.id);
      reveal(entry.day);
    },
    onMore: (at) =>
      replaceCalendarInUrl((before) => ({
        show: shown(before).show === 'day' ? 'list' : 'day',
        date: dayIn(at, timeZone),
      })),
    finding: finding
      ? { row: finding, times: times(finding), drawn: drawnTimes(times(finding), entries, grid.stack) }
      : null,
    onFind: (row) => {
      if (row.id === findingId) return setFindingId(null);
      setFindingId(row.id);
      const first = times(row)[0];
      if (first) reveal(dayIn(new Date(first.start), timeZone));
    },
    bookedId,
    onSaved: ({ interviewId, scheduledAt, moved }) => {
      saved.current = true;
      setSelectedId(interviewId);
      setFindingId(null);
      if (!moved) setBookedId(interviewId);
      reveal(dayIn(new Date(scheduledAt), timeZone));
    },
    onDialogClosed: (event) => {
      if (saved.current && focusSelected()) event.preventDefault();
      saved.current = false;
    },
  };
}
