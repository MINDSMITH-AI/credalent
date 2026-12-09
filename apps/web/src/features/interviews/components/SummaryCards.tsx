'use client';
// AIV-P1-311: the three cards over the calendar (InterviewsCal.dc.html). Choosing one goes to what it names. Deviations:
// - scorecards due are red, not the artboard's orange: orange is "Today" (owner, 7 Dec 2026);
// - "Join" shows only with a saved meeting link this member may read (AIV-P1-197);
// - the first scorecard due reads "today, 08:30", not "this morning";
// - during an interview the card stays on it, as "Now", until its end;
// - "3 for Senior AI Engineer", not a shortened job title: the app has no short titles;
// - the scorecards-due card carries the scorecard icon beside its words (colour never alone, AIV-P1-380), and the "to
//   schedule" card is left out while nobody waits: the queue beside the calendar says "Everyone has a time" once, and
//   the card's detail text is whole, not clamped to two lines (AIV-P1-380).
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import type { ReactNode } from 'react';
import { PenIcon } from './CalendarIcons.tsx';
import { byJob, dayIn, isRunning, untilStart, type CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';

const card = 'relative flex min-w-0 rounded-card border p-5 text-start shadow-1';
/** The whole card is the button's target; "Join" sits above it. */
const stretched = 'cursor-pointer text-start after:absolute after:inset-0 after:rounded-card';
const number = 'font-display text-title leading-9 font-bold tabular-nums';

export function SummaryCards({
  view,
  waiting,
  onWaiting,
}: {
  view: CalendarView;
  /** People still to schedule; null for a member who cannot schedule, who gets no such card. */
  waiting: InterviewRow[] | null;
  onWaiting: () => void;
}) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const { due } = view;
  const jobs = byJob(waiting ?? []);
  const firstDue = due[0];
  const scorecards = due.flatMap((entry) => entry.rows.filter((row) => row.status === 'scorecard_due')).length;
  const dueLine =
    firstDue &&
    c(firstDue.day === dayIn(view.now, view.timeZone) ? 'due.whoToday' : 'due.who', {
      name: firstDue.rows[0]?.candidate ?? t('unnamed'),
      at: new Date(firstDue.start),
      zone: zoneLabel(view.timeZone),
    });
  const showWaiting = waiting !== null && waiting.length > 0;
  const named = jobs.slice(0, 2).map(({ job, rows }) => c('waiting.job', { count: rows.length, job }));
  return (
    <div
      className={`grid grid-cols-1 gap-4 ${showWaiting ? 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]' : 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]'}`}
    >
      <UpNext view={view} canSchedule={waiting !== null} />
      <Count
        tone={due.length > 0 ? 'due' : 'plain'}
        value={scorecards}
        label={c('due.label', { count: scorecards })}
        icon={due.length > 0 ? <PenIcon className="size-4" /> : null}
        onChoose={firstDue && (() => view.onGoTo(firstDue))}
      >
        {dueLine
          ? scorecards > 1
            ? c('due.more', { first: dueLine, count: scorecards - 1 })
            : dueLine
          : c('due.none')}
      </Count>
      {showWaiting && (
        <Count
          tone="plain"
          value={new Set(waiting.map((row) => row.candidateId)).size}
          label={c('waiting.label')}
          onChoose={onWaiting}
        >
          {jobs.length > 2 ? c('waiting.more', { jobs: named.join(', '), count: jobs.length - 2 }) : named.join(', ')}
        </Count>
      )}
    </div>
  );
}

function Count({
  tone,
  value,
  label,
  icon = null,
  onChoose,
  children,
}: {
  tone: 'due' | 'plain';
  value: number;
  label: string;
  icon?: ReactNode;
  onChoose: (() => void) | undefined;
  children: ReactNode;
}) {
  const ground = tone === 'due' ? 'border-err-border bg-err-bg' : 'border-border bg-surface';
  const body = (
    <>
      <span className={`block ${number}`}>{value}</span>
      <b className="flex items-center gap-1.5 text-body">
        {label}
        {icon}
      </b>
      <span className="block text-meta text-text-2">{children}</span>
    </>
  );
  return (
    <div className={`${card} ${ground}`}>
      {onChoose ? (
        <button type="button" onClick={onChoose} className={`w-full self-start ${stretched}`}>
          {body}
        </button>
      ) : (
        <p>{body}</p>
      )}
    </div>
  );
}

function UpNext({ view: { next, now, timeZone, onGoTo }, canSchedule }: { view: CalendarView; canSchedule: boolean }) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const tools = useTranslations('interviews.meetingTool');
  const ink = `${card} items-center gap-4 border-action bg-action text-on-action`;
  const first = next?.rows[0];
  if (!next || !first)
    return (
      <div className={ink}>
        <p>
          <span className="block text-meta opacity-75">{c('next.label')}</span>
          <b className="block text-section">{c('next.none')}</b>
          {canSchedule && <span className="text-body opacity-80">{c('next.noneHelp')}</span>}
        </p>
      </div>
    );
  const running = isRunning(next, now);
  const until = untilStart(next.start, now);
  const at = new Date(next.start);
  const name = first.candidate ?? t('unnamed');
  const joins = next.rows.flatMap((row) =>
    row.interviewer === null || row.status === 'cancelled'
      ? []
      : [row.client ? c('next.from', { name: row.interviewer, client: row.client }) : row.interviewer],
  );
  const call = next.rows.find((row) => row.meetingUrl && row.meetingTool);
  return (
    <div className={ink}>
      <span className="flex shrink-0 flex-col items-center rounded-card bg-hl px-3.5 py-2 text-hl-text">
        {running ? (
          <b className="text-card">{c('next.now')}</b>
        ) : (
          <>
            <b className={number}>{until.value}</b>
            <span className="text-meta font-bold">{c(`next.units.${until.unit}`, { value: until.value })}</span>
          </>
        )}
      </span>
      <button type="button" onClick={() => onGoTo(next)} className={`min-w-0 flex-1 ${stretched}`}>
        <span className="block text-meta opacity-75">
          {c(`next.${running ? 'nowAt' : next.day === dayIn(now, timeZone) ? 'at' : 'onDay'}`, {
            at,
            zone: zoneLabel(timeZone),
          })}
        </span>
        <b className="block text-section">
          {c('next.who', { name, round: first.roundName ?? t('roundNumber', { n: first.round }) })}
        </b>
        <span className="block text-body opacity-80">
          {joins.length > 0
            ? c('next.joins', { job: first.job, people: joins.join(', '), count: joins.length })
            : first.job}
        </span>
      </button>
      {call?.meetingUrl && call.meetingTool && (
        <a
          href={call.meetingUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={c('next.joinFor', { name, tool: tools(call.meetingTool) })}
          className="relative z-10 inline-flex h-10 shrink-0 items-center rounded-control bg-hl px-3.5 font-semibold text-hl-text pointer-coarse:min-h-11"
        >
          {c('next.join')}
        </a>
      )}
    </div>
  );
}
