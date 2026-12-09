'use client';
// AIV-P1-311: "To schedule" beside the calendar (InterviewsCal.dc.html), by job, each person once. Deviations:
// - "Free for you and the client" reads "No other interview in Credalent then.": Credalent sees no one's calendar;
// - under "Let Fatima pick a time instead" (TimeOffer.tsx) stand "Choose another time" and "Start interview", which
//   the list offers on an interview with no time;
// - "Planned 5 Dec" or "Falcon Pay will join" under the name: the app does not record "Client said yes on";
// - an interview started, done or cancelled without ever having a time is a record: it has a group of its own;
// - the score is "49 of 100" with "up to 60 if claims hold" and its bar under the name, not the artboard's ring and
//   percentage (AIV-P1-328: one notation everywhere).
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { IconButton } from '@credalent/ui';
import { CalendarSearch, Clock, Play } from 'lucide-react';
import { use } from 'react';
import { byJob, type CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { zonedParts, type ScheduleView } from '../domain/schedule.ts';
import { RowAction, RowActions } from './InterviewsList.tsx';
import { Match, PlanOutcome } from './SelectedInterview.tsx';
import { LetPickButton, OfferStatus } from './TimeOffer.tsx';

const RECORDS = ['in_progress', 'completed', 'cancelled'] as const;

export function ToSchedule({ view, schedule }: { view: CalendarView; schedule: ScheduleView | null }) {
  const c = useTranslations('interviews.calendar.queue');
  const waiting = view.untimed.filter((row) => row.status === 'to_schedule');
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-section">{c('title')}</h2>
        {waiting.length > 0 && (
          <span className="text-meta text-text-2 tabular-nums">
            {c('people', { count: new Set(waiting.map((row) => row.candidateId)).size })}
          </span>
        )}
      </div>
      {waiting.length === 0 && <p className="text-meta text-text-2">{c('none')}</p>}
      {byJob(waiting).map(({ jobId, job, rows }) => (
        <section key={jobId} aria-label={job}>
          <h3 className="pb-1.5 text-meta font-semibold text-text-2">{c('job', { job, count: rows.length })}</h3>
          <ul>
            {rows.map((row) => (
              <Person key={row.id} row={row} view={view} schedule={schedule} />
            ))}
          </ul>
        </section>
      ))}
      {schedule && waiting.length > 0 && (
        <p className="text-meta text-text-2">
          {view.show !== 'list' && <span className="hidden sm:inline">{c('tip')} </span>}
          {c('limit')}
        </p>
      )}
      {RECORDS.map((status) => {
        const records = view.untimed.filter((row) => row.status === status);
        return (
          records.length > 0 && (
            <section key={status} aria-label={c(status)}>
              <h3 className="pb-1.5 text-meta font-semibold text-text-2">
                {c('job', { job: c(status), count: records.length })}
              </h3>
              <ul>
                {records.map((row) => (
                  <Record key={row.id} row={row} />
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}

function Person({ row, view, schedule }: { row: InterviewRow; view: CalendarView; schedule: ScheduleView | null }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.queue');
  const { start } = use(RowActions);
  const name = row.candidate ?? t('unnamed');
  const round = row.roundName ?? t('roundNumber', { n: row.round });
  const finding = view.finding?.row.id === row.id ? view.finding : null;
  const times = finding?.times ?? null;
  // List has no calendar to drag onto or draw a time on.
  const draggable = schedule && view.show !== 'list';
  const drawn = view.show !== 'list' && finding?.drawn.length === times?.length;
  return (
    <li className="border-t border-border py-3">
      <div className="flex items-center gap-2.5">
        {/* Dragging is a shortcut for "Find a time", which the keyboard has too. */}
        <div
          className={`flex min-w-0 flex-1 items-center gap-2.5 ${draggable ? 'cursor-grab touch-pan-y' : ''}`}
          {...(draggable && { 'data-person': row.id })}
        >
          <span className="min-w-0 flex-1">
            <b className="block">{name}</b>
            <span className="block text-meta text-text-2">
              {row.ownerJoin
                ? c('joins', { round, client: row.ownerJoin.client })
                : c('planned', { round, at: new Date(row.plannedAt) })}
            </span>
            <Match row={row} />
          </span>
        </div>
        {schedule ? (
          <IconButton
            label={c('find')}
            aria-expanded={times !== null}
            aria-label={c('findFor', { name })}
            icon={<Clock aria-hidden="true" className="size-4" />}
            onClick={() => view.onFind(row)}
          />
        ) : (
          <RowAction row={row} />
        )}
      </div>
      <OfferStatus row={row} />
      {schedule && times && (
        <div className="flex flex-col gap-2 pt-2.5">
          <p className="text-meta text-text-2">
            {c(times.length > 0 ? 'free' : 'noneFree')}
            {times.length > 0 && drawn && ` ${c('alsoDrawn')}`}
          </p>
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a named group of buttons, not a form's fieldset */}
          <div role="group" aria-label={c('times', { name })} className="flex flex-wrap gap-1.5">
            {times.map(({ start: at, client }) => (
              <button
                key={at}
                type="button"
                onClick={() => schedule.onOpen(row, zonedParts(at, view.timeZone))}
                className="min-h-9 cursor-pointer rounded-control border-[1.5px] border-dashed border-text bg-surface px-2.5 text-meta font-semibold text-text tabular-nums hover:bg-surface-subtle pointer-coarse:min-h-11"
              >
                {client
                  ? c('offered', { slot: c('slot', { at: new Date(at), zone: zoneLabel(view.timeZone) }), client })
                  : c('slot', { at: new Date(at), zone: zoneLabel(view.timeZone) })}
              </button>
            ))}
          </div>
          <LetPickButton row={row} times={times.map((time) => time.start)} />
          <div className="-ms-3 flex flex-wrap gap-1">
            {/* Icon buttons, their words in a tooltip and the name (AIV-P1-319); "Let … pick" emails, so it keeps words. */}
            <IconButton
              variant="ghost"
              label={c('another')}
              icon={<CalendarSearch aria-hidden="true" className="size-4" />}
              onClick={() => schedule.onOpen(row)}
            />
            {start && (
              <IconButton
                variant="ghost"
                label={t('start')}
                icon={<Play aria-hidden="true" className="size-4" />}
                disabled={start.pending}
                onClick={() => start.onStart(row.id)}
                aria-label={t('startFor', { name })}
              />
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Record({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  return (
    <li className="flex flex-wrap items-center gap-2.5 border-t border-border py-3">
      <span className="min-w-0 flex-1">
        <b className="block">{row.candidate ?? t('unnamed')}</b>
        <span className="block text-meta text-text-2">
          {c('meta', { round: row.roundName ?? t('roundNumber', { n: row.round }), job: row.job })}
        </span>
        <Match row={row} />
      </span>
      <RowAction row={row} />
      <PlanOutcome row={row} />
    </li>
  );
}
