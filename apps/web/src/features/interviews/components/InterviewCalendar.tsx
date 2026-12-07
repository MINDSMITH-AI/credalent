'use client';
// AIV-P1-305: the one place FullCalendar v7 (MIT views only) is used. Loaded by a dynamic import when the calendar is
// open (CalendarSection), so the list page does not carry it. The toolbar, the panel and the dialogs are ours.
import FullCalendar, { useCalendarController, type EventApi, type ViewApi } from '@fullcalendar/react';
import dayGrid from '@fullcalendar/react/daygrid';
import list from '@fullcalendar/react/list';
import classic from '@fullcalendar/react/themes/classic';
import timeGrid from '@fullcalendar/react/timegrid';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '../calendar.css';
import { useLocale, useTranslations } from '@credalent/i18n/react';
import { useEffect } from 'react';
import { PRIORITY, type CalendarShow, type CalendarView } from '../domain/calendar.ts';
import { StatusLine } from './InterviewsList.tsx';

const VIEWS: Record<CalendarShow, string> = {
  month: 'dayGridMonth',
  week: 'timeGridWeek',
  day: 'timeGridDay',
  agenda: 'listWeek',
};
const time24 = { hour: '2-digit', minute: '2-digit', hour12: false } as const;
const plugins = [dayGrid, timeGrid, list, classic];
// A status must stay readable: a day of the week has room for one entry at a time, the day for three; "+2" leads on.
const crowded = { timeGridWeek: { eventMaxStack: 1 }, timeGridDay: { eventMaxStack: 3 } };

// The time, the name and the status always show; in a short entry the interviewers give way (the panel lists them).
const renderEntry = ({ event, timeText, view }: { event: EventApi; timeText: string; view: ViewApi }) => (
  <span
    data-entry={event.id}
    className={
      view.type === VIEWS.agenda
        ? 'flex flex-col gap-x-3 text-body sm:flex-row sm:flex-wrap'
        : 'flex max-h-full w-full min-w-0 flex-col overflow-hidden px-1 text-meta leading-4 wrap-break-word'
    }
  >
    <span className="flex shrink-0 gap-1.5">
      <span className="tabular-nums">{timeText}</span>
      <span className="truncate text-text-2">{event.extendedProps['round']}</span>
    </span>
    <span className="line-clamp-2 shrink-0 font-semibold">{event.title}</span>
    <span className="min-h-0 overflow-hidden text-text-2">{event.extendedProps['interviewers']}</span>
    <StatusLine status={event.extendedProps['status']} />
  </span>
);

function More({ count, text }: { count: number; text: string }) {
  const c = useTranslations('interviews.calendar');
  return (
    <>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{c('more', { count })}</span>
    </>
  );
}
const renderMore = ({ num, numericText }: { num: number; numericText: string }) => (
  <More count={num} text={numericText} />
);

export default function InterviewCalendar({ view, onMore }: { view: CalendarView; onMore: CalendarView['onMore'] }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const locale = useLocale();
  const controller = useCalendarController();
  const { show, date } = view;
  const timed = show === 'week' || show === 'day';
  // The URL is the source of truth: the toolbar changes it, and the library follows.
  useEffect(() => {
    controller.changeView(VIEWS[show]);
    controller.gotoDate(date);
  }, [controller, show, date]);
  return (
    <FullCalendar
      className="interview-calendar"
      controller={controller}
      plugins={plugins}
      locale={locale}
      timeZone={view.timeZone}
      initialView={VIEWS[show]}
      initialDate={date}
      headerToolbar={false}
      firstDay={1}
      // Week and Day scroll inside the page, which is what lets them open at 08:00.
      height={timed ? 'max(24rem, 70vh)' : 'auto'}
      scrollTime="08:00:00"
      allDaySlot={false}
      // Tall enough for a 45-minute entry to hold its time, name, interviewers and status.
      slotDuration="00:30:00"
      slotMinHeight={60}
      slotHeaderInterval="01:00"
      slotHeaderFormat={time24}
      eventTimeFormat={time24}
      displayEventEnd={false}
      eventDisplay="block"
      slotEventOverlap={false}
      views={crowded}
      eventOrder="start,priority,title"
      moreLinkClick={({ date: at }) => {
        onMore(at);
        return 'url'; // no view of the library's, so it opens no popover of its own
      }}
      moreLinkClass="calendar-more"
      moreLinkContent={renderMore}
      moreLinkHint={(count) => c('more', { count })}
      // The library announces its own popover, which never opens here.
      moreLinkDidMount={({ el }) => {
        el.removeAttribute('aria-haspopup');
        el.removeAttribute('aria-expanded');
      }}
      eventsHint={c('title')}
      timedText={c('times')}
      noEventsContent={c(`empty.${show}`)}
      nowIndicator
      eventInteractive
      events={view.entries.map(({ id, start, end, status, rows }) => ({
        id,
        start,
        end,
        // One application's round, so every row names the same candidate and round.
        title: rows[0]?.candidate ?? t('unnamed'),
        extendedProps: {
          status,
          priority: PRIORITY.indexOf(status),
          round: rows[0]?.roundName ?? t('roundNumber', { n: rows[0]?.round ?? 1 }),
          interviewers: rows.map((row) => row.interviewer ?? t('you')).join(', '),
        },
      }))}
      listItemEventBeforeClass="hidden"
      blockEventClass="calendar-entry"
      eventContent={renderEntry}
      eventClick={({ event }) => view.onSelect(event.id)}
    />
  );
}
