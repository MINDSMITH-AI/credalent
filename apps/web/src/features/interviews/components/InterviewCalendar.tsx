'use client';
// AIV-P1-305: the one place FullCalendar v7 (MIT views only) is used. Loaded by a dynamic import when the calendar is
// open (CalendarSection), so the list page does not carry it. The toolbar, the panel and the dialogs are ours.
import FullCalendar, { useCalendarController, type EventApi } from '@fullcalendar/react';
import dayGrid from '@fullcalendar/react/daygrid';
import list from '@fullcalendar/react/list';
import classic from '@fullcalendar/react/themes/classic';
import timeGrid from '@fullcalendar/react/timegrid';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '../calendar.css';
import { useTranslations } from '@credalent/i18n/react';
import { useEffect } from 'react';
import type { CalendarEntry, CalendarRange, CalendarShow } from '../domain/calendar.ts';
import { StatusChip } from './InterviewsList.tsx';

export type InterviewCalendarProps = {
  entries: CalendarEntry[];
  timeZone: string;
  show: CalendarShow;
  /** Said by the Agenda when nothing falls in its days. */
  empty: string;
  /** YYYY-MM-DD in `timeZone`. */
  date: string;
  onSelect: (id: string, el: HTMLElement) => void;
  onRange: (range: CalendarRange) => void;
};

const VIEWS: Record<CalendarShow, string> = {
  month: 'dayGridMonth',
  week: 'timeGridWeek',
  day: 'timeGridDay',
  agenda: 'listWeek',
};
const time24 = { hour: '2-digit', minute: '2-digit', hour12: false } as const;
const plugins = [dayGrid, timeGrid, list, classic];

function Entry({ event, timeText }: { event: EventApi; timeText: string }) {
  const t = useTranslations('interviews');
  const round = event.extendedProps['round'];
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-meta">
      <span className="tabular-nums">{timeText}</span>
      <span className="font-semibold">{event.title}</span>
      <span className="text-text-2">{typeof round === 'string' ? round : t('roundNumber', { n: Number(round) })}</span>
      <StatusChip status={event.extendedProps['status']} />
    </span>
  );
}
const renderEntry = ({ event, timeText }: { event: EventApi; timeText: string }) => (
  <Entry event={event} timeText={timeText} />
);

export default function InterviewCalendar({
  entries,
  timeZone,
  show,
  date,
  empty,
  onSelect,
  onRange,
}: InterviewCalendarProps) {
  const t = useTranslations('interviews');
  const controller = useCalendarController();
  // The URL is the source of truth: the toolbar changes it, and the library follows.
  useEffect(() => {
    controller.changeView(VIEWS[show]);
    controller.gotoDate(date);
  }, [controller, show, date]);
  return (
    <div className="interview-calendar">
      <FullCalendar
        controller={controller}
        plugins={plugins}
        timeZone={timeZone}
        initialView={VIEWS[show]}
        initialDate={date}
        headerToolbar={false}
        firstDay={1}
        height="auto"
        scrollTime="08:00:00"
        // Fifteen-minute rows, so a 45-minute entry is tall enough for its name, round and status.
        slotDuration="00:15:00"
        slotHeaderInterval="01:00"
        slotHeaderFormat={time24}
        eventTimeFormat={time24}
        noEventsContent={empty}
        nowIndicator
        eventInteractive
        events={entries.map((entry) => ({
          id: entry.id,
          start: entry.start,
          end: entry.end,
          title: [...new Set(entry.rows.map((row) => row.candidate ?? t('unnamed')))].join(', '),
          extendedProps: { status: entry.status, round: entry.rows[0]?.roundName ?? entry.rows[0]?.round },
        }))}
        eventContent={renderEntry}
        eventClick={({ event, el }) => onSelect(event.id, el)}
        datesSet={({ view, startStr, endStr }) =>
          onRange({ title: view.title, startDay: startStr.slice(0, 10), endDay: endStr.slice(0, 10) })
        }
      />
    </div>
  );
}
