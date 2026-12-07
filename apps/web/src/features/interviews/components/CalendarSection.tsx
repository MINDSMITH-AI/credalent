'use client';
// AIV-P1-305: the calendar beside the list's own table, from Interviews.dc.html's rows. No artboard draws it. Deviations:
// - The calendar grid is FullCalendar v7 (owner's word, 7 Dec 2026), drawn with Case file tokens; the toolbar, the
//   "Not scheduled yet" panel and the chosen interview's panel are @credalent/ui.
// - "Not scheduled yet" is beside the calendar from 1536 px and below it under that: beside it on a smaller screen, a
//   day of the week is too narrow for an entry's status.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, SegmentedControl } from '@credalent/ui';
import dynamic from 'next/dynamic';
import { useRef } from 'react';
import { SHOWS, type CalendarView } from '../domain/calendar.ts';
import { InterviewPanel } from './InterviewPanel.tsx';
import { RowAction } from './InterviewsList.tsx';

// The library loads only when the calendar is open (a separate chunk), so the list page does not carry it.
const InterviewCalendar = dynamic(() => import('./InterviewCalendar.tsx'), {
  ssr: false,
  loading: () => <Loading />,
});

function Loading() {
  const t = useTranslations('interviews');
  return <p className="text-body text-text-2">{t('loading')}</p>;
}

/** "List | Calendar", above both. */
export function CalendarSwitch({ view }: { view: CalendarView }) {
  const t = useTranslations('interviews.calendar');
  return (
    <SegmentedControl
      legend={t('switchLabel')}
      className="self-start"
      options={[
        { value: 'list', label: t('list') },
        { value: 'calendar', label: t('calendar') },
      ]}
      value={view.calendar ? 'calendar' : 'list'}
      onValueChange={(value) => view.onCalendarChange(value === 'calendar')}
    />
  );
}

export function CalendarSection({ view }: { view: CalendarView }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const heading = useRef<HTMLHeadingElement>(null);
  const waiting = useRef<HTMLElement>(null);
  const sevenDays = view.show === 'month' || view.show === 'week';
  return (
    <section aria-label={c('title')} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-2" aria-label={c('navLabel')}>
          <Button onClick={view.onPrevious}>{c('previous')}</Button>
          <Button onClick={view.onToday}>{c('today')}</Button>
          <Button onClick={view.onNext}>{c('next')}</Button>
          <h2 ref={heading} tabIndex={-1} aria-live="polite" className="font-display sm:ms-2 text-section text-text">
            {view.title}
          </h2>
        </nav>
        <div className="flex flex-wrap items-end gap-3">
          {/* While the card is below the calendar, out of sight. A button, not an anchor: the URL holds the calendar only. */}
          {view.unscheduled.length > 0 && (
            <Button className="2xl:hidden" onClick={() => waiting.current?.focus()}>
              {c('unscheduledCount', { count: view.unscheduled.length })}
            </Button>
          )}
          <SegmentedControl
            legend={c('showLabel')}
            options={SHOWS.map((value) => ({ value, label: c(`shows.${value}`) }))}
            value={view.show}
            onValueChange={(value) => view.onShowChange(SHOWS.find((show) => show === value) ?? 'week')}
          />
        </div>
      </div>
      <p className="text-meta text-text-2">{c('timeZone', { timeZone: view.timeZone })}</p>
      {view.empty && view.show !== 'agenda' && <p className="text-body text-text-2">{c(`empty.${view.show}`)}</p>}
      <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_16rem]">
        {/* Seven days keep their width and scroll sideways in here on a small screen; focusable, for the arrow keys. */}
        {view.ready ? (
          <div className="overflow-x-auto" {...(sevenDays && { tabIndex: 0, role: 'group', 'aria-label': view.title })}>
            <div className={sevenDays ? 'min-w-232' : undefined}>
              <InterviewCalendar
                view={view}
                onMore={(at) => {
                  view.onMore(at);
                  // "+1" goes with the week it was in; the heading says where it led.
                  heading.current?.focus();
                }}
              />
            </div>
          </div>
        ) : (
          <Loading />
        )}
        <section ref={waiting} tabIndex={-1} aria-label={c('unscheduledTitle')}>
          <Card title={c('unscheduledTitle')} level={2}>
            {view.unscheduled.length === 0 ? (
              <p className="text-meta text-text-2">{c('unscheduledEmpty')}</p>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
                {view.unscheduled.map((row) => (
                  <li key={row.id} className="flex flex-col gap-1">
                    <span className="font-semibold">{row.candidate ?? t('unnamed')}</span>
                    <span className="text-meta text-text-2">
                      {c('unscheduledItem', {
                        job: row.job,
                        round: row.roundName ?? t('roundNumber', { n: row.round }),
                      })}
                    </span>
                    <RowAction row={row} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      </div>
      <InterviewPanel view={view} />
    </section>
  );
}
