'use client';
// AIV-P1-311: "Selected" beside the calendar (InterviewsCal.dc.html): the chosen interview, no pop-up. Deviations:
// - its actions are outlined, not ink: "Schedule interview" is the page's one primary button (DESIGN.md);
// - "More actions" holds what the list offers and the artboard does not draw (start, meeting link, interviewers);
// - Reschedule, Send invitation, Plan next round and the "More actions" ones are icon buttons, the words in a tooltip
//   and the accessible name (owner, 8 Dec 2026), as in the list; Join and the scorecard link keep their words;
// - "Interview guide" only once a guide is stored (AGENTS.md 1.6), "Open scorecard" until then: the same page;
// - the ring's number is the evidence score; its accessible name adds the "up to" range (AGENTS.md 1.6).
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { IconButton, MatchRing, buttonClassName } from '@credalent/ui';
import { CalendarArrowUp, CalendarClock, Send } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { use, useState } from 'react';
import { ConsentLines } from '@/features/interview-consent';
import { dayIn, isRunning, untilStart, type CalendarEntry, type CalendarView } from '../domain/calendar.ts';
import { scorecardHref, startable, type InterviewRow } from '../domain/interviews.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import { ArrowIcon, ClockIcon, LinkIcon, PeopleIcon, SearchIcon } from './CalendarIcons.tsx';
import { PanelActions, RowActions } from './InterviewsList.tsx';
import { RemindMe } from './TimeOffer.tsx';

/** The evidence score as a ring, for who may see it; nothing otherwise. */
export function Match({ row, size }: { row: InterviewRow; size: 'card' | 'row' }) {
  const t = useTranslations();
  if (!row.match) return null;
  const { backed, upTo } = row.match;
  return (
    <MatchRing
      size={size}
      value={backed}
      label={upTo > backed ? t('score.backedUpToCompact', { backed, upTo }) : t('score.backed', { backed })}
      unit={t('ranking.simple.matchUnit')}
      percentSign={t('ranking.simple.percentSign')}
      unavailableLabel={t('score.unavailable')}
    />
  );
}

/** What "Plan the next round" did, beside the interview it was about; mounted first, so its text is announced. */
export function PlanOutcome({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const { planNext } = use(RowActions);
  return (
    <output className="text-meta text-text-2 empty:absolute">
      {planNext?.outcome && planNext.interviewId === row.id && t(`planNextOutcome.${planNext.outcome}`)}
    </output>
  );
}

export function SelectedInterview({ view, schedule }: { view: CalendarView; schedule: ScheduleView | null }) {
  const c = useTranslations('interviews.calendar.selected');
  return view.selected ? (
    <Chosen entry={view.selected} view={view} schedule={schedule} />
  ) : (
    <p className="text-meta text-text-2">{c('none')}</p>
  );
}

function Chosen({
  entry,
  view,
  schedule,
}: {
  entry: CalendarEntry;
  view: CalendarView;
  schedule: ScheduleView | null;
}) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.selected');
  const format = useFormatter();
  const [first] = entry.rows;
  if (!first) return null;
  const taking = entry.rows.filter((row) => row.status !== 'cancelled' || entry.status === 'cancelled');
  const tests = [...new Set(entry.rows.flatMap((row) => row.competencies))];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Match row={first} size="card" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-card font-bold">{first.candidate ?? t('unnamed')}</h3>
          <span className="text-meta text-text-2">
            {c('job', { job: first.job, round: first.roundName ?? t('roundNumber', { n: first.round }) })}
          </span>
        </div>
      </div>
      <p className="flex gap-2 font-semibold">
        <span className="flex h-lh items-center">
          <ClockIcon className="size-3.5" />
        </span>
        <When entry={entry} view={view} />
      </p>
      <div className="flex gap-2 text-meta text-text-2">
        <span className="flex h-lh items-center">
          <PeopleIcon className="size-3.5" />
        </span>
        <p>
          {format.list(
            taking.map((row) => {
              const name = row.interviewer ?? t('you');
              return row.client ? c('from', { name, client: row.client }) : name;
            }),
          )}
          {entry.rows
            .filter((row) => !taking.includes(row))
            .map((row) => (
              <span key={row.id} className="block">
                {row.interviewer ? c('notTakingPart', { name: row.interviewer }) : c('youNotTakingPart')}
              </span>
            ))}
        </p>
      </div>
      {first.consent !== undefined && <ConsentLines consent={first.consent} scheduledAt={first.scheduledAt} />}
      {entry.look === 'withdrawn' && (
        <p className="text-meta text-text-2">
          {first.interviewer ? c('withdrawn', { name: first.interviewer }) : c('youWithdrawn')}
        </p>
      )}
      {tests.length > 0 && (
        <div>
          <h4 className="text-meta font-semibold text-text-2">{c('test')}</h4>
          <ul className="mt-1.5 flex flex-col gap-1">
            {tests.map((name) => (
              <li key={name} className="flex gap-2">
                <span className="flex h-lh items-center text-text-2">
                  <SearchIcon className="size-3.5" />
                </span>
                {name}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Actions entry={entry} now={view.now} schedule={schedule} />
    </div>
  );
}

function When({ entry, view }: { entry: CalendarEntry; view: CalendarView }) {
  const c = useTranslations('interviews.calendar');
  const from = new Date(entry.start);
  const when = c(entry.day === dayIn(view.now, view.timeZone) ? 'selected.whenToday' : 'selected.when', {
    from,
    to: new Date(entry.end),
  });
  if (entry.look === 'next') {
    const until = untilStart(entry.start, view.now);
    return c(`selected.starts.${until.unit}`, { when, value: until.value });
  }
  if (isRunning(entry, view.now)) return c('selected.running', { when });
  if (entry.look === 'scorecard_due') return c('selected.done', { when });
  return entry.status === 'scheduled' ? when : c('selected.state', { when, state: c(`looks.${entry.look}`) });
}

/** The two or three things to do now, then the rest of what the list offers, per interviewer. */
function Actions({ entry, now, schedule }: { entry: CalendarEntry; now: Date; schedule: ScheduleView | null }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar.selected');
  const { start, planNext } = use(RowActions);
  const [more, setMore] = useState(false);
  const name = entry.rows[0]?.candidate ?? t('unnamed');
  // Yours first: the scorecard to open in a round with several interviewers.
  const row =
    entry.rows.find((r) => r.interviewer === null && r.status === entry.status) ??
    entry.rows.find((r) => r.status === entry.status);
  if (!row || entry.status === 'cancelled') return null;
  const booked = entry.status === 'scheduled';
  const live = entry.look === 'next' || entry.status === 'in_progress' || isRunning(entry, now);
  const call =
    entry.status === 'completed'
      ? undefined
      : (entry.rows.find((r) => r.meetingUrl) ?? entry.rows.find((r) => r.meetingTool));
  const nextRound = entry.rows.find((r) => r.nextRound);
  const round = nextRound?.nextRound?.name ?? t('roundNumber', { n: nextRound?.nextRound?.round ?? 1 });
  const join =
    call?.meetingTool &&
    (call.meetingUrl ? (
      <a href={call.meetingUrl} target="_blank" rel="noopener noreferrer" className={buttonClassName('secondary')}>
        <LinkIcon />
        {c('joinOn', { tool: t(`meetingTool.${call.meetingTool}`) })}
        <span className="sr-only"> {c('newWindow')}</span>
      </a>
    ) : (
      <p className="w-full text-meta text-text-2">{c('linkSaved', { tool: t(`meetingTool.${call.meetingTool}`) })}</p>
    ));
  const move = booked && schedule && (
    <IconButton
      label={t('schedule.move')}
      icon={<CalendarClock aria-hidden="true" className="size-4" />}
      onClick={() => schedule.onOpen(row)}
      aria-label={t('schedule.moveFor', { name })}
    />
  );
  const openRows = entry.rows.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
  const starts = openRows.filter((r) => start && startable(r, schedule !== null));
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {live && join}
        {entry.status !== 'completed' && (
          // scorecardHref builds the path from the interview id, which typed routes cannot check.
          <Link href={scorecardHref(row.id) as Route} className={buttonClassName('secondary')}>
            {entry.status === 'scorecard_due'
              ? c('fill')
              : !live && row.guide && row.guide !== 'failed'
                ? c('guide')
                : t('openScorecard')}
          </Link>
        )}
        {/* Not while it runs: "Fill in scorecard" is there early, the scorecard is due at the interview's end. */}
        {!live && <RemindMe row={row} />}
        {!live && move}
        {nextRound && planNext && (
          <IconButton
            label={t('planNext', { round })}
            icon={<CalendarArrowUp aria-hidden="true" className="size-4" />}
            disabled={planNext.pending}
            onClick={() => planNext.onPlan(nextRound.id)}
            aria-label={t('planNextFor', { round, name })}
          />
        )}
        {entry.rows.map((each) => (
          <PlanOutcome key={each.id} row={each} />
        ))}
      </div>
      {openRows.length > 0 && (starts.length > 0 || schedule || (!live && join)) && (
        <details className="border-t border-border pt-2" onToggle={(event) => setMore(event.currentTarget.open)}>
          <summary className="flex min-h-10 cursor-pointer items-center text-meta font-semibold text-text-2 hover:text-text">
            {c('more')}
            <ArrowIcon className="ms-1.5 size-3.5 -rotate-90" />
          </summary>
          {/* Drawn once open: buttons in a closed <details> never finish a colour transition. */}
          {more && (
            <div className="flex flex-wrap gap-2 pt-1">
              {!live && join}
              {live && move}
              {booked && schedule?.canInvite && (
                <IconButton
                  label={c('invite')}
                  icon={<Send aria-hidden="true" className="size-4" />}
                  onClick={() => schedule.onInvite(row)}
                  aria-label={c('inviteFor', { name })}
                />
              )}
              {openRows.map((each) => (
                <PanelActions key={each.id} row={each} starts={starts.includes(each)} many={openRows.length > 1} />
              ))}
            </div>
          )}
        </details>
      )}
    </>
  );
}
