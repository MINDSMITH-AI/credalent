'use client';
// AIV-P1-514: the "Up next" card of R-Interviews.dc.html (Credalent Blue), over the calendar. Deviations:
// - the time to start is the shared Stat ("20", "min"), not the artboard's ring: the Ring's arc means backed evidence
//   (AGENTS.md 1.6), and a countdown is not a share of anything;
// - the chip counts the competencies the interview tests ("2 competencies to test"), not "evidence-linked questions"
//   and "1 claim to test": the interviews list does not read the guide's questions or which of them test a claim;
// - "Join" shows only with a saved meeting link this member may read (AIV-P1-197), and is outlined, not primary:
//   "Schedule" in the header is the page's one primary button (DESIGN.md);
// - during an interview the card stays on it, as "Now", until its end; with nothing booked it says so;
// - the scorecards due and people to schedule are in the summary line and under "Waiting on you", not cards of their own.
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { buttonClassName, Card, Chip, Stat } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { PenIcon } from './CalendarIcons.tsx';
import { dayIn, isRunning, untilStart, type CalendarView } from '../domain/calendar.ts';
import { scorecardHref } from '../domain/interviews.ts';

export function UpNext({
  view: { next, now, timeZone, onGoTo },
  canSchedule,
}: {
  view: CalendarView;
  canSchedule: boolean;
}) {
  const t = useTranslations('interviews');
  const c = useTranslations('interviews.calendar');
  const tools = useTranslations('interviews.meetingTool');
  const first = next?.rows[0];
  if (!next || !first)
    return (
      <Card as="section" aria-label={c('next.label')} contentClassName="flex flex-col gap-1.5">
        <span className="text-eyebrow uppercase text-text-3">{c('next.label')}</span>
        <h2 className="text-card">{c('next.none')}</h2>
        {canSchedule && <p className="text-body text-text-2">{c('next.noneHelp')}</p>}
      </Card>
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
  const tests = new Set(next.rows.flatMap((row) => row.competencies)).size;
  return (
    <Card as="section" aria-label={c('next.label')} contentClassName="flex flex-wrap items-center gap-6">
      {running ? (
        <Stat value={c('next.now')} caption={c('next.underWay')} />
      ) : (
        <Stat value={String(until.value)} caption={c(`next.units.${until.unit}`, { value: until.value })} />
      )}
      <div className="flex min-w-60 flex-1 flex-col gap-1.5">
        {/* Goes to the interview on the calendar and in "Selected". */}
        <button type="button" onClick={() => onGoTo(next)} className="cursor-pointer text-start">
          <span className="block text-eyebrow uppercase text-text-3">
            {c(`next.${running ? 'nowAt' : next.day === dayIn(now, timeZone) ? 'at' : 'onDay'}`, {
              at,
              zone: zoneLabel(timeZone),
            })}
          </span>
          <b className="block text-card">
            {c('next.who', { name, round: first.roundName ?? t('roundNumber', { n: first.round }) })}
          </b>
          <span className="block text-meta text-text-2">
            {joins.length > 0
              ? c('next.joins', { job: first.job, people: joins.join(', '), count: joins.length })
              : first.job}
          </span>
        </button>
        {tests > 0 && (
          <div className="flex flex-wrap gap-2">
            <Chip tone="info" icon={<PenIcon className="size-3.5" />}>
              {c('next.tests', { count: tests })}
            </Chip>
          </div>
        )}
      </div>
      {/* scorecardHref builds the path from an opaque id, which typed routes cannot check. */}
      <Link href={scorecardHref(first.id) as Route} className={buttonClassName('secondary')}>
        {c('next.scorecard')}
      </Link>
      {call?.meetingUrl && call.meetingTool && (
        <a
          href={call.meetingUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={c('next.joinFor', { name, tool: tools(call.meetingTool) })}
          className={buttonClassName('secondary')}
        >
          {c('next.join')}
        </a>
      )}
    </Card>
  );
}
