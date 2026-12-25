'use client';
// AIV-P1-311: the one place FullCalendar v7 (MIT views and its interaction plugin) is used. Loaded by a dynamic import
// from CalendarSection, so no other page carries it. The toolbar, Selected, To schedule and the dialogs are ours.
import FullCalendar, { useCalendarController, type EventApi, type EventInput } from '@fullcalendar/react';
import dayGrid from '@fullcalendar/react/daygrid';
import interaction, { Draggable } from '@fullcalendar/react/interaction';
import classic from '@fullcalendar/react/themes/classic';
import timeGrid from '@fullcalendar/react/timegrid';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '../calendar.css';
import { useFormatter, useLocale, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { createContext, use, useEffect, useRef, type RefObject } from 'react';
import {
  dayIn,
  isCrowded,
  INTERVIEW_MINUTES,
  LUNCH,
  PRIORITY,
  untilStart,
  type CalendarEntry,
  type CalendarShow,
  type CalendarView,
  type PickedTime,
} from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { zonedParts } from '../domain/schedule.ts';
import { ClockIcon, LOOK_ICONS, PeopleIcon } from './CalendarIcons.tsx';

const VIEWS: Record<Exclude<CalendarShow, 'list'>, string> = {
  month: 'dayGridMonth',
  week: 'timeGridWeek',
  day: 'timeGridDay',
};
const time24 = { hour: '2-digit', minute: '2-digit', hour12: false } as const;
const plugins = [dayGrid, timeGrid, interaction, classic];

type Face = { entry: CalendarEntry; now: Date; isNew: boolean; isSelected: boolean; crowded: boolean };
/** Where the entry is drawn: while it is dragged, the time it would be dropped at. */
type At = { at: Date | null; isMirror: boolean };

/** Time and name, then the state's icon and word (a shorter word where two stand side by side), then round and job. */
function EntryFace({ entry, now, isNew, isSelected, crowded, at, isMirror }: Face & At) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const face = useRef<HTMLSpanElement>(null);
  // The button is the library's, so its pressed state is set on it here.
  useEffect(() => {
    face.current?.closest('[role="button"]')?.setAttribute('aria-pressed', String(isSelected));
  }, [isSelected]);
  const zone = zoneLabel(useTimeZone());
  const [first] = entry.rows;
  // Scored before its time: the clock, not the completed tick (AIV-P1-487).
  const Icon = entry.early ? ClockIcon : LOOK_ICONS[entry.look];
  const until = entry.look === 'next' ? untilStart(entry.start, now) : null;
  const look = entry.early ? 'early' : entry.look;
  const word = until ? c(`until.${until.unit}`, { value: until.value }) : c(`looks.${look}`);
  const short = until ? c(`untilShort.${until.unit}`, { value: until.value }) : c(`short.${look}`);
  return (
    <span ref={face} data-entry={entry.id} data-look={entry.look} className="calendar-face">
      <span className="calendar-name">
        {/* Beside "+1" the hour at the side says the time, and the room goes to the name; while dragged it still shows. */}
        <b className={crowded && !isMirror ? 'sr-only' : 'tabular-nums'}>
          {c('at', { at: at ?? new Date(entry.start), zone })}
        </b>{' '}
        {first?.candidate ?? t('unnamed')}
      </span>
      <span data-status={entry.look} className="calendar-state">
        <Icon className="size-3" />
        <span className="calendar-long">{word}</span>
        <span className="calendar-short">{short}</span>
        {until && until.unit !== 'day' && (
          // Beside "+1" there is room for "20m" only; it is read as "20 min".
          <span className="calendar-tiny">
            <span aria-hidden="true">{c(`untilTiny.${until.unit}`, { value: until.value })}</span>
            <span className="sr-only">{short}</span>
          </span>
        )}
        {isNew && <span className="calendar-new">{c('looks.booked')}</span>}
      </span>
      <span className="calendar-meta">
        {entry.rows.some((row) => row.client) && (
          <>
            <PeopleIcon className="me-1 inline size-3" />
            <span className="sr-only">{c('clientJoins')} </span>
          </>
        )}
        {c('meta', {
          round: first?.roundName ?? t('roundNumber', { n: first?.round ?? 1 }),
          // Whose part it was: the candidate's interview is not the one that was called off.
          job: entry.look === 'withdrawn' ? (first?.interviewer ?? t('you')) : (first?.job ?? ''),
        })}
      </span>
    </span>
  );
}

function SlotFace({ start }: { start: string }) {
  const c = useTranslations('interviews.calendar');
  const zone = zoneLabel(useTimeZone());
  return (
    <span className="calendar-face">
      <span className="calendar-name">
        <b className="tabular-nums">{c('at', { at: new Date(start), zone })}</b> {c('freeSlot')}
      </span>
      <span className="calendar-meta">{c('clickToBook')}</span>
    </span>
  );
}

const renderEvent = ({ event, isMirror = false }: { event: EventApi; isMirror?: boolean }) =>
  event.extendedProps['face'] ? (
    <EntryFace {...(event.extendedProps['face'] as Face)} at={event.start} isMirror={isMirror} />
  ) : event.extendedProps['slot'] ? (
    <SlotFace start={event.extendedProps['slot'] as string} />
  ) : (
    <span className="calendar-lunch-word">{event.title}</span>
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

type Heads = Pick<CalendarView, 'entries' | 'timeZone' | 'now' | 'show' | 'grid'>;
const DayHeads = createContext<Heads | null>(null);

/** "Mon / 7 / 3 interviews" at the head of a day's column, "Free day" with none; in Month the weekday alone. */
function DayHead({ date }: { date: Date }) {
  const c = useTranslations('interviews.calendar');
  const format = useFormatter();
  const heads = use(DayHeads);
  if (!heads) return null;
  // The library's date is midnight in the calendar's own zone.
  const day = dayIn(date, heads.timeZone);
  const at = new Date(`${day}T00:00:00Z`);
  const weekday = format.dateTime(at, { weekday: 'short', timeZone: 'UTC' });
  if (heads.show === 'month') return <span className="calendar-weekday">{weekday}</span>;
  const count = heads.entries.filter((entry) => entry.day === day && entry.status !== 'cancelled').length;
  return (
    <span className="calendar-head" data-today={day === dayIn(heads.now, heads.timeZone) || undefined}>
      <span>{weekday}</span>
      <b className="tabular-nums">{format.dateTime(at, { day: 'numeric', timeZone: 'UTC' })}</b>
      <span>{c('dayCount', { count })}</span>
      {heads.grid.outsideDays.includes(at.getUTCDay()) && <span>{c('outsideWeek')}</span>}
    </span>
  );
}
const renderHead = ({ date }: { date: Date }) => <DayHead date={date} />;

export type InterviewCalendarProps = {
  view: CalendarView;
  onMore: CalendarView['onMore'];
  onSelect: CalendarView['onSelect'];
  /** Opens the Schedule dialog; null for a member who cannot schedule. Nothing is booked here. */
  schedule: {
    onSlot: (at: PickedTime) => void;
    onEmpty: (at: PickedTime) => void;
    onDropPerson: (interviewId: string, at: PickedTime) => void;
    onMove: (row: InterviewRow, at: PickedTime) => void;
  } | null;
  /** "To schedule", whose people can be dragged onto the calendar. */
  queue: RefObject<HTMLElement | null>;
};

export default function InterviewCalendar({ view, onMore, onSelect, schedule, queue }: InterviewCalendarProps) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const locale = useLocale();
  const controller = useCalendarController();
  const { date, timeZone, grid } = view;
  const show = view.show === 'list' ? 'week' : view.show;
  const draggable = schedule !== null;
  // The URL is the source of truth: the toolbar changes it, and the library follows.
  useEffect(() => {
    controller.changeView(VIEWS[show]);
    controller.gotoDate(date);
  }, [controller, show, date]);
  useEffect(() => {
    if (!draggable || !queue.current) return;
    // `create: false`: a dropped person only opens the dialog, so nothing is ever added to the calendar to take back.
    const people = new Draggable(queue.current, {
      itemSelector: '[data-person]',
      eventData: { create: false, duration: { minutes: INTERVIEW_MINUTES } },
    });
    return () => people.destroy();
  }, [draggable, queue]);

  /** Where a press or a drop landed, as the dialog's fields take it: in Month the day only. */
  const picked = (at: Date, allDay: boolean): PickedTime =>
    allDay ? { date: dayIn(at, timeZone), time: '' } : zonedParts(at.toISOString(), timeZone);
  const entries: EventInput[] = view.entries.map((entry) => ({
    id: entry.id,
    start: entry.start,
    end: entry.end,
    title: entry.rows[0]?.candidate ?? t('unnamed'),
    className: `calendar-entry look-${entry.look}${entry.id === view.selected?.id ? ' is-selected' : ''}`,
    startEditable: draggable && entry.status === 'scheduled',
    extendedProps: {
      suggested: 0,
      priority: PRIORITY.indexOf(entry.status),
      face: {
        entry,
        now: view.now,
        isNew: entry.rows.some((row) => row.id === view.bookedId),
        isSelected: entry.id === view.selected?.id,
        crowded: show === 'week' && isCrowded(entry, view.entries, grid.stack),
      } satisfies Face,
    },
  }));
  const slots: EventInput[] = (view.finding?.drawn ?? []).map(({ start }) => ({
    id: `slot-${start}`,
    start,
    end: new Date(Date.parse(start) + INTERVIEW_MINUTES * 60_000).toISOString(),
    title: c('freeSlot'),
    className: 'calendar-entry calendar-slot',
    startEditable: false,
    extendedProps: { slot: start, suggested: 1 },
  }));
  return (
    <DayHeads value={view}>
      <FullCalendar
        className="interview-calendar"
        controller={controller}
        plugins={plugins}
        locale={locale}
        timeZone={timeZone}
        initialView={VIEWS[show]}
        initialDate={date}
        headerToolbar={false}
        firstDay={view.firstDay}
        fixedWeekCount={false}
        // The work week, and the weekend day or late hour that holds an interview (gridOf). The page scrolls, never a box.
        hiddenDays={grid.hiddenDays}
        slotMinTime={grid.start}
        slotMaxTime={grid.end}
        height="auto"
        allDaySlot={false}
        slotDuration="00:30:00"
        snapDuration="00:15:00"
        slotHeaderInterval="01:00"
        slotHeaderFormat={time24}
        slotMinHeight={38}
        slotHeaderClass={({ isFirst }) => (isFirst ? 'calendar-hour calendar-first' : 'calendar-hour')}
        slotLaneClass={({ isMinor }) => (isMinor ? 'calendar-half' : '')}
        nowIndicatorHeaderClass="calendar-now-arrow"
        nowIndicatorLineClass="calendar-now"
        borderless
        displayEventEnd={false}
        eventDisplay="block"
        slotEventOverlap={false}
        eventMaxStack={grid.stack}
        // Interviews take their places before any suggested time.
        eventOrder="suggested,start,priority,title"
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
        dayHeaderContent={renderHead}
        eventsHint={c('title')}
        timedText={c('times')}
        nowIndicator
        eventInteractive
        eventDurationEditable={false}
        droppable={draggable}
        events={[
          ...entries,
          ...slots,
          {
            title: c('lunch'),
            daysOfWeek: [1, 2, 3, 4, 5],
            startTime: LUNCH.start,
            endTime: LUNCH.end,
            display: show === 'month' ? 'none' : 'background',
            className: 'calendar-lunch',
            interactive: false,
          },
        ]}
        eventContent={renderEvent}
        backgroundEventContent={renderEvent}
        eventClick={({ event }) => {
          const slot = event.extendedProps['slot'] as string | undefined;
          if (slot) schedule?.onSlot(zonedParts(slot, timeZone));
          else if (event.extendedProps['face']) onSelect(event.id);
        }}
        dateClick={({ date: at, allDay }) => {
          const picks = picked(at, allDay);
          if (schedule && (allDay ? picks.date >= dayIn(view.now, timeZone) : at > view.now)) schedule.onEmpty(picks);
        }}
        drop={({ draggedEl, date: at, allDay }) =>
          schedule?.onDropPerson(draggedEl.dataset['person'] ?? '', picked(at, allDay))
        }
        eventDrop={({ event, revert }) => {
          // SAFETY: a drop moves nothing (AGENTS.md 1.5): the entry goes back at once, and the dialog asks about the new time.
          const at = event.start;
          const row = view.entries
            .find((entry) => entry.id === event.id)
            ?.rows.find((each) => each.status === 'scheduled');
          revert();
          if (at && row) schedule?.onMove(row, zonedParts(at.toISOString(), timeZone));
        }}
      />
    </DayHeads>
  );
}
