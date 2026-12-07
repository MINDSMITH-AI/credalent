import { useTimeZone } from '@credalent/i18n/react';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  parseCalendarParams,
  shiftDate,
  toCalendarEntries,
  todayIn,
  type CalendarEntry,
  type CalendarRange,
  type CalendarShow,
  type CalendarView,
} from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';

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
  const router = useRouter();
  const pathname = usePathname();
  const params = parseCalendarParams(useSearchParams());
  // Null on the server and the first paint, then the phone width, so a phone never flashes the week.
  const narrow = useSyncExternalStore(onNarrowChange, isNarrow, () => null);
  const [now] = useState(() => new Date());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [range, setRange] = useState<CalendarRange | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { entries, unscheduled } = useMemo(() => toCalendarEntries(rows, timeZone), [rows, timeZone]);

  const show: CalendarShow = params.show ?? (narrow ? 'agenda' : 'week');
  const date = params.date ?? todayIn(timeZone, now);
  const go = (next: { calendar: boolean; show?: CalendarShow | undefined; date?: string | undefined }) => {
    const query = new URLSearchParams();
    if (next.calendar) query.set('view', 'calendar');
    if (next.calendar && next.show) query.set('show', next.show);
    if (next.calendar && next.date) query.set('date', next.date);
    // The path is this page's own, which typed routes cannot check.
    router.replace((query.size ? `${pathname}?${query}` : pathname) as Route, { scroll: false });
  };
  const step = (by: -1 | 1) => go({ calendar: true, show, date: shiftDate(date, show, by) });
  const selected: CalendarEntry | null = entries.find((entry) => entry.id === selectedId) ?? null;
  return {
    calendar: params.calendar,
    onCalendarChange: (calendar: boolean) =>
      go({ calendar, show: params.show ?? undefined, date: params.date ?? undefined }),
    timeZone,
    /** False until the width is known: the grid waits, so a phone never flashes the week. */
    ready: narrow !== null,
    show,
    date,
    onShowChange: (value: CalendarShow) => go({ calendar: true, show: value, date: params.date ?? undefined }),
    onToday: () => go({ calendar: true, show }),
    onPrevious: () => step(-1),
    onNext: () => step(1),
    entries,
    unscheduled,
    range,
    onRange: (next: CalendarRange) =>
      setRange((last) =>
        last && last.title === next.title && last.startDay === next.startDay && last.endDay === next.endDay
          ? last
          : next,
      ),
    /** Entries inside the days on show: none reads "No interviews this week." */
    inRange: range ? entries.filter((e) => e.day >= range.startDay && e.day < range.endDay).length : null,
    selected,
    onSelect: (id: string, el: HTMLElement) => {
      opener.current = el;
      setSelectedId(id);
    },
    onClose: () => setSelectedId(null),
    /** Focus goes back to the entry the panel was opened from (WCAG 2.4.3). */
    onCloseFocus: (event: Event) => {
      if (!opener.current?.isConnected) return;
      event.preventDefault();
      opener.current.focus();
    },
  };
}
