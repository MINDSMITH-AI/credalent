'use client';
// AIV-P1-514: "Waiting on you" beside the calendar (R-Interviews.dc.html, Credalent Blue): the scorecards due, then the
// people to schedule as the shared row Accordion, whose chevron is "Find a time for …" (AIV-P1-311). Deviations:
// - no initials avatar: @credalent/ui has none, and the name leads the row;
// - "Send invitation" on a person with no time is "Let Huda pick a time instead" (TimeOffer.tsx), which emails them
//   times to pick: an invitation needs a booked time, and a booked one's "Send invitation" is in "Selected";
// - "To schedule" is an info chip with a clock, not the artboard's violet: violet is the assistant's only;
// - the mono tool name sits once in the assistant strip under the header, not in each row;
// - the heads are the shared CardHead and a 16 px h3 per group; the rows stay the shared Accordion, whose expanding
//   "Find a time" panel a DataTable row cannot hold (AIV-P1-694);
// - the people stay grouped by job, and the interviews held without a booked time keep their own groups (records);
// - "Free for you and the client" reads "No other interview in Credalent then.": Credalent sees no one's calendar;
// - beside "Pick another time" stands "Start interview", which the list offers on an interview with no time;
// - "Planned 5 Dec" or "Falcon Pay will join" under the name: the app does not record "Client said yes on";
// - an interview started, done or cancelled without ever having a time is a record: it has a group of its own;
// - the score is "49 of 100" with "up to 60 if claims hold" and its bar under the name, not the artboard's ring and
//   percentage (AIV-P1-328: one notation everywhere).
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Accordion, Button, buttonClassName, CardHead, Chip } from '@credalent/ui';
import { Play } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { use, type ReactNode } from 'react';
import { byJob, type CalendarView } from '../domain/calendar.ts';
import { scorecardHref, type InterviewRow } from '../domain/interviews.ts';
import { zonedParts, type ScheduleView } from '../domain/schedule.ts';
import { ClockIcon, PenIcon } from './CalendarIcons.tsx';
import { RowAction, RowActions } from './InterviewsList.tsx';
import { Match, PlanOutcome } from './SelectedInterview.tsx';
import { LetPickButton, OfferStatus, useOpenOffer, WithdrawTimesButton } from './TimeOffer.tsx';

const RECORDS = ['in_progress', 'completed', 'cancelled'] as const;
/** A row of the card, as the row Accordion draws its summary. */
const ROW = 'flex flex-wrap items-center gap-4 border-t border-border py-3 ps-6 pe-4';

export function ToSchedule({ view, schedule }: { view: CalendarView; schedule: ScheduleView | null }) {
  const c = useTranslations('interviews.calendar.queue');
  const waiting = view.untimed.filter((row) => row.status === 'to_schedule');
  const due = view.waiting;
  const dueIds = new Set(due.map((row) => row.id));
  return (
    <>
      <CardHead
        level={2}
        title={c('title')}
        action={
          waiting.length > 0 && (
            <span className="text-meta text-text-2 tabular-nums">
              {c('people', { count: new Set(waiting.map((row) => row.candidateId)).size })}
            </span>
          )
        }
        className="pb-3"
      />
      {due.length > 0 && (
        <Group label={c('due')}>
          {due.map((row) => (
            <Due key={row.id} row={row} onSelect={view.onSelect} />
          ))}
        </Group>
      )}
      {waiting.length === 0 && <p className="border-t border-border px-6 py-3 text-meta text-text-2">{c('none')}</p>}
      {byJob(waiting).map(({ jobId, job, rows }) => (
        <Group key={jobId} label={job} heading={c('job', { job, count: rows.length })}>
          {rows.map((row) =>
            schedule ? (
              <Person key={row.id} row={row} view={view} schedule={schedule} />
            ) : (
              <li key={row.id} className={ROW}>
                <Who row={row} />
                <RowAction row={row} />
              </li>
            ),
          )}
        </Group>
      ))}
      {schedule && waiting.length > 0 && <p className="px-6 pb-3 text-meta text-text-2">{c('limit')}</p>}
      {RECORDS.map((status) => {
        // A scorecard already listed under "due" is not listed again as an interview in progress.
        const records = view.untimed.filter((row) => row.status === status && !dueIds.has(row.id));
        return (
          records.length > 0 && (
            <Group key={status} label={c(status)} heading={c('job', { job: c(status), count: records.length })}>
              {records.map((row) => (
                <Record key={row.id} row={row} />
              ))}
            </Group>
          )
        );
      })}
    </>
  );
}

function Group({ label, heading = label, children }: { label: string; heading?: string; children: ReactNode }) {
  return (
    <section aria-label={label}>
      <h3 className="px-6 pt-3 pb-2 text-card text-text">{heading}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Who({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.queue');
  const round = row.roundName ?? t('roundNumber', { n: row.round });
  return (
    <span className="min-w-0 flex-1 basis-40">
      <b className="block">{row.candidate ?? t('unnamed')}</b>
      <span className="block text-meta text-text-2">
        {row.ownerJoin
          ? c('joins', { round, client: row.ownerJoin.client })
          : c('planned', { round, at: new Date(row.plannedAt) })}
      </span>
      <Match row={row} />
    </span>
  );
}

/** A scorecard that is due: its chip and "Open scorecard". */
function Due({ row, onSelect }: { row: InterviewRow; onSelect: (id: string) => void }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.queue');
  const name = row.candidate ?? t('unnamed');
  return (
    <li className={ROW}>
      {/* Shows it in "Selected", where "Remind me" is; a due interview has no event to click in the list. */}
      <button
        type="button"
        onClick={() => onSelect(row.id)}
        // Its own line, so the name and job are not squeezed by the chip and button (AIV-P1-787).
        className="min-w-0 basis-full cursor-pointer text-start"
      >
        <b className="block">{name}</b>
        <span className="block text-meta text-text-2">
          {c('dueMeta', { round: row.roundName ?? t('roundNumber', { n: row.round }), job: row.job })}
        </span>
      </button>
      <Chip tone="err" icon={<PenIcon className="size-3.5" />}>
        {c('dueChip')}
      </Chip>
      {/* scorecardHref builds the path from an opaque id, which typed routes cannot check. */}
      <Link
        href={scorecardHref(row.id, row.from) as Route}
        aria-label={c('openFor', { name })}
        className={buttonClassName('secondary', 'compact')}
      >
        {c('open')}
      </Link>
    </li>
  );
}

function Person({ row, view, schedule }: { row: InterviewRow; view: CalendarView; schedule: ScheduleView }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.queue');
  const { start } = use(RowActions);
  const name = row.candidate ?? t('unnamed');
  const offer = useOpenOffer(row);
  // With no time left to choose, there is one to schedule again.
  const offered = offer !== null && offer.state !== 'allGone';
  const finding = view.finding?.row.id === row.id ? view.finding : null;
  const times = finding?.times ?? null;
  // List has no calendar to drag onto or draw a time on.
  const draggable = view.show !== 'list';
  const drawn = view.show !== 'list' && finding?.drawn.length === times?.length;
  return (
    <li>
      <Accordion
        toggleLabel={c('findFor', { name })}
        open={times !== null}
        onOpenChange={() => view.onFind(row)}
        title={
          // Dragging is a shortcut for "Find a time", which the keyboard has too.
          <span
            className={`block ${draggable ? 'cursor-grab touch-pan-y' : ''}`}
            {...(draggable && { 'data-person': row.id })}
          >
            {name}
          </span>
        }
        meta={
          <>
            {row.ownerJoin
              ? c('joins', { round: row.roundName ?? t('roundNumber', { n: row.round }), client: row.ownerJoin.client })
              : c('planned', {
                  round: row.roundName ?? t('roundNumber', { n: row.round }),
                  at: new Date(row.plannedAt),
                })}
            <Match row={row} />
            <OfferStatus row={row} />
            {/* Under the name, not beside it, where it wrapped the text in the narrow column (AIV-P1-787). An offer
                waiting for the candidate's choice says so above: not "To schedule" as well (AIV-P1-784). */}
            {!offered && (
              <span className="mt-1 flex">
                <Chip tone="info" icon={<ClockIcon className="size-3.5" />}>
                  {c('chip')}
                </Chip>
              </span>
            )}
          </>
        }
      >
        {times && (
          <>
            <p className="text-meta text-text-2">
              {c(times.length > 0 ? 'free' : 'noneFree')}
              {times.length > 0 && drawn && ` ${c('alsoDrawn')}`}
            </p>
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a named group of buttons, not a form's fieldset */}
            <div role="group" aria-label={c('times', { name })} className="flex flex-wrap gap-2">
              {times.map(({ start: at, client }) => (
                <Button
                  key={at}
                  size="compact"
                  onClick={() => schedule.onOpen(row, zonedParts(at, view.timeZone))}
                  className="tabular-nums"
                >
                  {client
                    ? c('offered', { slot: c('slot', { at: new Date(at), zone: zoneLabel(view.timeZone) }), client })
                    : c('slot', { at: new Date(at), zone: zoneLabel(view.timeZone) })}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <LetPickButton row={row} times={times.map((time) => time.start)} />
              <WithdrawTimesButton row={row} />
              <Button size="compact" onClick={() => schedule.onOpen(row)}>
                {c('another')}
              </Button>
              {start && (
                <Button
                  size="compact"
                  disabled={start.pending}
                  onClick={() => start.onStart(row.id, row.from)}
                  aria-label={t('startFor', { name })}
                >
                  <Play aria-hidden="true" className="size-4" />
                  {t('start')}
                </Button>
              )}
            </div>
          </>
        )}
      </Accordion>
    </li>
  );
}

function Record({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  return (
    <li className={ROW}>
      <span className="min-w-0 flex-1 basis-40">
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
