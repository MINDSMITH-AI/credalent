'use client';
// AIV-P1-514: the Interviews page, from docs/01-design/artboards/R-Interviews.dc.html (Credalent Blue), over AIV-P1-311's
// calendar (InterviewsCal.dc.html). The calendar stays FullCalendar (AGENTS.md 4), drawn with the tokens as the Calendar
// component spec says (docs/01-design/credalent-blue/components/Calendar): the next interview in brand, today on
// brand-subtle, the now line in err-text. Day, Week and Month (and List) are the header's segments (ShowControl).
// Deviations, besides those at the top of UpNext, SelectedInterview and ToSchedule:
// - the artboard's static five-day strip (.cr-cal) is the interactive calendar: the spec keeps .cr-cal for emails;
// - "Selected" stands beside the calendar above "Waiting on you": the spec opens a chosen interview in a side panel;
// - no "Redesign: calendar" tag, and no "What changed" and "How this maps onto FullCalendar" panels (owner; notes);
// - colours by state (owner, 7 Dec 2026): upcoming blue, today orange, scorecard due red, done green; each with its icon
//   and word, and "New" on the one just booked;
// - no text under 13 px, the product's smallest (the artboard uses 10.5 to 12), so an hour is 76 px tall, not 70;
// - the right-hand column stands below the calendar where a day would be too narrow for a state's word (a window under
//   about 1,392 px), and in List;
// - the toolbar is the shared buttons and segmented control, so its other views have no white ground;
// - the legend says "Suggested time", as the rest of the page does, not "Suggested slot";
// - an interview is drawn 45 minutes long, the one length the product has;
// - the hours stand in the body face, and the legend keeps to one row from a laptop's width up (AIV-P1-380);
// - the days follow the workspace's work week (Mon to Fri, Sun to Thu or 7 days, AIV-P1-354); a day outside it that
//   holds an interview is drawn with the note "Outside your work week".
import { useFormatter, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, SegmentedControl, Tooltip, Card } from '@credalent/ui';
import dynamic from 'next/dynamic';
import { use, useRef, type RefObject } from 'react';
import { LOOKS, SHOWS, type CalendarLook, type CalendarView } from '../domain/calendar.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import { ArrowIcon, LOOK_ICONS } from './CalendarIcons.tsx';
import { ListBody } from './InterviewsList.tsx';
import { SelectedInterview } from './SelectedInterview.tsx';
import { UpNext } from './UpNext.tsx';
import { ToSchedule } from './ToSchedule.tsx';

// The library is a chunk of its own: only this page loads it, and not for List.
const InterviewCalendar = dynamic(() => import('./InterviewCalendar.tsx'), {
  ssr: false,
  loading: () => <Loading />,
});

function Loading() {
  const t = useTranslations('interviews');
  return <p className="p-4 text-body text-text-2">{t('loading')}</p>;
}

/** Named where the state is always explained; the other two only when one is on show. */
const ALWAYS: CalendarLook[] = ['next', 'today', 'upcoming', 'scorecard_due', 'completed'];

export function CalendarSection({
  view,
  schedule,
  selectedId,
}: {
  view: CalendarView;
  /** The Schedule dialog, for admins and recruiters; null for anyone else. */
  schedule: ScheduleView | null;
  /** The id of "Selected", where focus goes after a time is saved. */
  selectedId: string;
}) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const said = view.chosen?.rows[0];
  const heading = useRef<HTMLHeadingElement>(null);
  const calendar = useRef<HTMLElement>(null);
  const selected = useRef<HTMLElement>(null);
  const queue = useRef<HTMLElement>(null);
  const waiting = view.untimed.filter((row) => row.status === 'to_schedule');
  const isList = view.show === 'list';
  const select = (id: string) => {
    view.onSelect(id);
    // Below the calendar, "Selected" would change out of sight.
    const below = (selected.current?.offsetTop ?? 0) > (calendar.current?.offsetTop ?? 0);
    if (below) selected.current?.focus();
  };
  return (
    <div className="flex flex-col gap-6">
      {/* Says who was chosen, once: the card itself counts down, so it is not a live region. */}
      <output className="sr-only">
        {said &&
          c('selected.said', {
            name: said.candidate ?? t('unnamed'),
            round: said.roundName ?? t('roundNumber', { n: said.round }),
          })}
      </output>
      <UpNext
        view={{
          ...view,
          onGoTo: (entry) => {
            view.onGoTo(entry);
            selected.current?.focus();
          },
        }}
        canSchedule={schedule !== null}
      />
      <div className="@container">
        <div
          className={`grid grid-cols-1 items-start gap-5 ${isList ? '' : '@min-[68rem]:grid-cols-[minmax(0,1fr)_22.5rem]'}`}
        >
          <Card as="section" flush ref={calendar} aria-label={c('title')} className="min-w-0">
            <Toolbar view={view} heading={heading} />
            {!view.ready ? (
              <Loading />
            ) : view.show === 'list' ? (
              <div className="p-4">{use(ListBody)}</div>
            ) : (
              <>
                {view.grid.shown.length === 0 && (
                  <div className="border-b border-border px-4 py-3">
                    <p className="text-body text-text-2">{c(`empty.${view.show}`)}</p>
                  </div>
                )}
                {/* A phone that chooses Week or Month keeps readable days and scrolls sideways in here. */}
                <div
                  className="overflow-x-auto"
                  {...(view.show !== 'day' && { tabIndex: 0, role: 'group', 'aria-label': c(`shows.${view.show}`) })}
                >
                  <div className={view.show === 'day' ? undefined : 'min-w-160'}>
                    <InterviewCalendar
                      view={view}
                      onSelect={select}
                      onMore={(at) => {
                        view.onMore(at);
                        // "+1" goes with the week it was in; the heading says where it led.
                        heading.current?.focus();
                      }}
                      schedule={
                        schedule && {
                          onSlot: (at) => view.finding && schedule.onOpen(view.finding.row, at),
                          onEmpty: (at) => schedule.onPick(waiting, at),
                          onDropPerson: (id, at) => {
                            const row = waiting.find((each) => each.id === id);
                            if (row) schedule.onOpen(row, at);
                          },
                          onMove: schedule.onOpen,
                        }
                      }
                      queue={queue}
                    />
                  </div>
                </div>
                <Legend view={view} />
              </>
            )}
          </Card>
          <div
            className={`grid grid-cols-1 items-start gap-4 ${isList ? 'md:grid-cols-2' : 'md:grid-cols-2 @min-[68rem]:grid-cols-1'}`}
          >
            <Card
              as="section"
              ref={selected}
              id={selectedId}
              tabIndex={-1}
              aria-labelledby={`${selectedId}-title`}
              contentClassName="flex flex-col gap-2.5"
            >
              <h2 id={`${selectedId}-title`} className="text-meta font-bold text-text-2">
                {c('selected.title')}
              </h2>
              <SelectedInterview key={view.selected?.id} view={view} schedule={schedule} />
            </Card>
            {(schedule ||
              view.untimed.length > 0 ||
              view.waiting.length > 0 ||
              view.due.some((entry) => entry.rows.some((row) => row.status === 'scorecard_due'))) && (
              // A long queue scrolls in its card beside the calendar, so it never leaves a blank page under it (AIV-P1-690).
              <Card
                as="section"
                flush
                ref={queue}
                tabIndex={-1}
                aria-label={c('queue.title')}
                className={isList ? undefined : '@min-[68rem]:max-h-128 @min-[68rem]:overflow-y-auto'}
                contentClassName="pb-2"
              >
                <ToSchedule view={view} schedule={schedule} />
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Toolbar({ view, heading }: { view: CalendarView; heading: RefObject<HTMLHeadingElement | null> }) {
  const c = useTranslations('interviews.calendar');
  const { show } = view;
  return (
    <div className="flex flex-wrap items-center gap-2.5 border-b border-border px-4 py-3.5">
      {show !== 'list' && (
        <nav className="flex gap-1" aria-label={c('navLabel')}>
          {/* Compact like "Today", so the shared Tooltip on the house arrow rather than IconButton (AIV-P1-319). */}
          <Tooltip content={c(`previous.${show}`)}>
            <Button size="compact" onClick={view.onPrevious} aria-label={c(`previous.${show}`)}>
              <ArrowIcon className="size-4 rtl:-scale-x-100" />
            </Button>
          </Tooltip>
          <Button size="compact" onClick={view.onToday}>
            {c('today')}
          </Button>
          <Tooltip content={c(`nextStep.${show}`)}>
            <Button size="compact" onClick={view.onNext} aria-label={c(`nextStep.${show}`)}>
              <ArrowIcon className="size-4 -scale-x-100 rtl:scale-x-100" />
            </Button>
          </Tooltip>
        </nav>
      )}
      <h2 ref={heading} tabIndex={-1} aria-live="polite" className="text-card font-bold">
        <Title view={view} />
      </h2>
      <span className="text-meta text-text-2">{c('timeZone', { zone: zoneLabel(view.timeZone) })}</span>
    </div>
  );
}

/** Day, Week, Month and List: the page header's segments (R-Interviews.dc.html), which change the calendar's view. */
export function ShowControl({ view }: { view: Pick<CalendarView, 'show' | 'onShowChange'> }) {
  const c = useTranslations('interviews.calendar');
  return (
    <SegmentedControl
      legend={c('showLabel')}
      className="[&>legend]:sr-only"
      options={SHOWS.map((value) => ({ value, label: c(`shows.${value}`) }))}
      value={view.show}
      onValueChange={(value) => view.onShowChange(SHOWS.find((each) => each === value) ?? 'week')}
    />
  );
}

/** The days on show in words: "7 to 11 December", with the year when it is not this one. */
function Title({ view: { show, grid, now, timeZone } }: { view: CalendarView }) {
  const c = useTranslations('interviews.calendar');
  const format = useFormatter();
  if (show === 'list') return c('allInterviews');
  const first = new Date(grid.first);
  const last = new Date(grid.last);
  const year =
    grid.last.slice(0, 4) === format.dateTime(now, { year: 'numeric', timeZone }) ? {} : { year: 'numeric' as const };
  const long = { month: 'long', timeZone: 'UTC' } as const;
  if (show === 'month') return format.dateTime(first, { ...long, year: 'numeric' });
  if (show === 'day') return format.dateTime(first, { ...long, ...year, weekday: 'long', day: 'numeric' });
  const sameMonth = grid.first.slice(0, 7) === grid.last.slice(0, 7);
  return c('range', {
    from: format.dateTime(first, { day: 'numeric', timeZone: 'UTC', ...(!sameMonth && { month: 'long' }) }),
    to: format.dateTime(last, { ...long, ...year, day: 'numeric' }),
  });
}

function Legend({ view }: { view: CalendarView }) {
  const c = useTranslations('interviews.calendar');
  const looks = LOOKS.filter((look) => ALWAYS.includes(look) || view.grid.shown.some((entry) => entry.look === look));
  return (
    <ul
      aria-label={c('legend')}
      className="interview-legend flex flex-wrap gap-x-3 gap-y-1.5 lg:flex-nowrap border-t border-border px-4 py-3 text-meta text-text-2"
    >
      {looks.map((look) => {
        const Icon = LOOK_ICONS[look];
        return (
          <li key={look} className="flex items-center gap-1.5">
            <span className={`legend-swatch look-${look}`}>
              <Icon className="size-3" />
            </span>
            {c(`looks.${look}`)}
          </li>
        );
      })}
      <li className="flex items-center gap-1.5">
        <span className="legend-swatch calendar-slot" />
        {c('looks.suggested')}
      </li>
      <li className="flex items-center gap-1.5">
        <span className="calendar-new">{c('looks.booked')}</span>
        {c('justBooked')}
      </li>
    </ul>
  );
}
