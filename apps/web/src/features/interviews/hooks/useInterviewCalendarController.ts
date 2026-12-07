import { useFormatter, useTimeZone } from '@credalent/i18n/react';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, useSyncExternalStore } from 'react';
import {
  dayIn,
  parseCalendarParams,
  shiftDate,
  shownDays,
  toCalendarEntries,
  type CalendarParams,
  type CalendarView,
} from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { focusEntry, replaceCalendarInUrl } from '../services/calendarPage.ts';

const phone = '(max-width: 639px)';
const isNarrow = () => window.matchMedia(phone).matches;
const onNarrowChange = (listener: () => void) => {
  const query = window.matchMedia(phone);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/**
 * The Interviews page's "List | Calendar" switch and the calendar's state (AIV-P1-305). The URL holds the switch, the
 * show and the date and nothing else; the chosen interview is state here, never a URL value (AGENTS.md 1.2). The rows
 * are the list's own, so the calendar shows no more than the list.
 */
export function useInterviewCalendarController(rows: InterviewRow[]): CalendarView {
  const timeZone = useTimeZone();
  const format = useFormatter();
  const params = parseCalendarParams(useSearchParams());
  // Null on the server and the first paint, then the phone width, so a phone never flashes the week.
  const narrow = useSyncExternalStore(onNarrowChange, isNarrow, () => null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const opener = useRef<string | null>(null);
  const next = useRef<(() => void) | null>(null);
  const { entries, unscheduled } = toCalendarEntries(rows, timeZone);

  const today = () => dayIn(new Date(), timeZone);
  const shown = ({ show, date }: CalendarParams) => ({
    show: show ?? (narrow ? ('agenda' as const) : ('week' as const)),
    date: date ?? today(),
  });
  const step = (by: -1 | 1) =>
    replaceCalendarInUrl((now) => {
      const { show, date } = shown(now);
      return { show, date: shiftDate(date, show, by) };
    });
  const { show, date } = shown(params);
  const { first, last } = shownDays(date, show);
  return {
    calendar: params.calendar,
    onCalendarChange: (calendar) => replaceCalendarInUrl(() => ({ calendar })),
    timeZone,
    ready: narrow !== null,
    show,
    date,
    // With `ready`: before it the show is a guess, and Node and the browser space a range differently (hydration).
    title:
      narrow === null
        ? ''
        : format.dateTimeRange(new Date(first), new Date(last), {
            ...(show === 'day' && { weekday: 'long' }),
            ...(show !== 'month' && { day: 'numeric' }),
            month: show === 'month' ? 'long' : 'short',
            year: 'numeric',
            timeZone: 'UTC',
          }),
    onShowChange: (value) => replaceCalendarInUrl(() => ({ show: value })),
    onToday: () => replaceCalendarInUrl(() => ({ date: today() })),
    onPrevious: () => step(-1),
    onNext: () => step(1),
    entries,
    unscheduled,
    empty: !entries.some(({ day }) => day >= first && day <= last),
    selected: entries.find((entry) => entry.id === selectedId) ?? null,
    onSelect: (id) => {
      opener.current = id;
      setSelectedId(id);
    },
    onMore: (at) =>
      replaceCalendarInUrl((now) => ({ show: now.show === 'day' ? 'agenda' : 'day', date: dayIn(at, timeZone) })),
    onClose: () => setSelectedId(null),
    onLeave: (open) => {
      next.current = open;
      setSelectedId(null);
    },
    onCloseFocus: (event) => {
      event.preventDefault();
      if (opener.current) focusEntry(opener.current);
      next.current?.();
      next.current = null;
    },
  };
}
