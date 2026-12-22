'use client';
// AIV-P1-506: now "Jobs by pace", the Credalent Blue artboard R-Desk 2.1 (docs/01-design/artboards/R-Desk.dc.html): one
// shared Card of rows, each a job with its Mix of backed, claim and unknown competency scores. Deviations: no "On pace" /
// "Needs evidence" chip (Credalent holds no pace for a job, so none is invented), and for the same reason the heading
// reads "Your jobs", not "Jobs by pace" (owner, 22 Dec 2026); each row keeps its one next action,
// highest score and suggestions legend from Simple mode (AIV-P1-266), and its bar is the artboard's Mix, not the colour
// bar; the rows are not one big link, because the row holds its own action button; two open jobs of one title read
// apart ("QA Automation Engineer · Payments platform", else the creation date) here and on every other desk row, which
// the artboard's distinct sample titles never need (AIV-P1-489).
// AIV-P1-266: "Your jobs", from board S.1 (docs/01-design/artboards/SimpleDesk.dc.html): one card per open job the
// member may see, with its best match, client and CVs, its suggestions as a bar and one next action. Deviations:
// - the fourth bucket is "Needs more evidence", not "Unlikely fit": thin evidence is a gap to close, never a reason to
//   reject (AGENTS.md 1.6), as Simple mode's Results names it (AIV-P1-263);
// - the bar's colours are the status tokens, and the bar is an image named with every bucket's count in words, beside
//   the card's own legend: the shared ReviewBadge per bucket with its icon, word and count, buckets at 0 left out
//   (AIV-P1-379); the stages the ticket's example names ("In review", "Round 1") are the suggestion buckets here, the
//   Desk's one model of where people are, so the legend uses their words; each card also shows an "Observed" marker;
// - a job nobody is assessed on is a compact card: title, "No one assessed yet" and its one action, with no ring, bar
//   or legend (AIV-P1-379);
// - the highest score is the shared ScoreWithUncertainty under "Highest score", "82 of 100 backed by evidence · up to
//   90 if claims hold", not the board's "82% best" ring (AIV-P1-328: one notation everywhere); with nobody assessed it
//   reads "No one assessed yet" instead of a figure (AGENTS.md 1.7);
// - "Send shortlist" and "Decide Round 2" open the job's pack (the send-shortlist page is AIV-P1-268), "Review top 3"
//   and "Request evidence from N" its ranking, "Add CVs" its Add CVs page; a hiring owner, who neither sends nor invites,
//   gets "Decide Round 2" or "Open candidates" (its ranking); each action is a secondary button (one primary per
//   view) and its accessible name adds the job;
// - the CVs line adds " · N assessed" (omitted with none): the ranking's count, so the Desk, Jobs and Candidates agree
//   (AIV-P1-321); the board does not draw it;
// - the page puts this card in a right rail from 1280 px up, and each title links to the job's candidates (owner, 15 Dec 2026);
// - the cards wrap to one column on narrow screens instead of a fixed two-column grid;
// - with no open job, a line under "No open jobs yet." switches to the demo workspace ("See a filled job in the demo
//   workspace Meridian Talent"): the board does not draw it; it is the owner's decision on AIV-P1-294 (AIV-P1-295). It
//   is a button posting the audited switch, never a link carrying a workspace id.

import { useTranslations } from '@credalent/i18n/react';
import { Card, CardHead, Empty, Mix, ReviewBadge, ValueBasis, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { Score } from '@/features/ranking';
import { SUGGESTIONS } from '@/features/ranking/domain/simple.ts';
import { nextStepHref, type DemoWorkspace, type JobCard } from '../domain/desk.ts';

/** Each bucket with people in it: icon, word and count, never colour alone; none for a bucket at 0. */
function Legend({ counts }: { counts: JobCard['counts'] }) {
  const t = useTranslations('ranking.suggestion');
  const d = useTranslations('desk.simple');
  return (
    <ul aria-label={d('legend')} className="flex flex-wrap gap-1.5">
      {SUGGESTIONS.map(
        (s) =>
          counts[s] > 0 && (
            <li key={s}>
              <ReviewBadge review={s} label={d('legendItem', { word: t(s), count: counts[s] })} />
            </li>
          ),
      )}
    </ul>
  );
}

/** The title goes straight to the job's candidates (owner, 15 Dec 2026: from the desk, one click to the job). */
function Title({ job }: { job: JobCard }) {
  return (
    <h3 className="text-card font-bold">
      <Link href={jobPageHref(job.jobId, 'candidates') as Route} className="hover:underline">
        {job.title}
      </Link>
    </h3>
  );
}

function Row({ job }: { job: JobCard }) {
  const t = useTranslations('desk.simple');
  const observed = useTranslations('ranking')('observed');
  const kpi = useTranslations('desk.kpi');
  const total = SUGGESTIONS.reduce((sum, s) => sum + job.counts[s], 0);
  const action = 'count' in job.next ? t(job.next.kind, { count: job.next.count }) : t(job.next.kind);
  const link = (
    // The hrefs are built from opaque ids, which typed routes cannot check.
    <Link
      href={nextStepHref(job.jobId, job.next) as Route}
      aria-label={t('nextLabel', { action, job: job.title })}
      className={buttonClassName('secondary', 'wrap')}
    >
      {action}
    </Link>
  );
  if (total === 0 || job.best === null)
    return (
      <li className="flex flex-col gap-2 border-t border-border px-6 py-4">
        <Title job={job} />
        <span className="text-meta text-text-2">{t('noBest')}</span>
        <div className="mt-1">{link}</div>
      </li>
    );
  const { backed, claim, unknown } = job.coverage;
  return (
    <li className="flex flex-col gap-3.5 border-t border-border px-6 py-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Title job={job} />
        <span className="text-meta text-text-2">
          {job.client
            ? t('clientCvs', { client: job.client, count: job.cvs, assessed: job.assessed })
            : t('cvs', { count: job.cvs, assessed: job.assessed })}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-meta font-bold text-text-2">{t('best')}</span>
        {/* The caption always under the bar, never beside it on some cards. */}
        <div className="*:flex-col *:items-start">
          <Score score={job.best} />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-meta font-bold text-text-2">{t('mixTitle')}</span>
        <Mix
          backed={backed}
          claim={claim}
          unknown={unknown}
          label={kpi('mix', { backed, claim, unknown })}
          unavailableLabel={t('noBest')}
        />
      </div>
      <Legend counts={job.counts} />
      <div className="mt-auto flex flex-col items-start gap-2">
        <span className="inline-flex flex-wrap items-center gap-2 text-meta text-text-2">
          {t('toInterview', { interview: job.counts.interview, verify: job.counts.verifyFirst })}
          <ValueBasis basis="observed" label={observed} />
        </span>
        {link}
      </div>
    </li>
  );
}

// shortcut: the rail shows the first jobs only, so it ends near the lists beside it; rank by pace when a job holds one.
const RAIL_JOBS = 4;

/**
 * "Your jobs": one card per open job, in the jobs' order; "No open jobs yet." with none, and under it the demo workspace
 * to switch to when there is one (`switchTo` is the audited `switchWorkspace` action).
 */
export function JobCards({
  jobs,
  demo,
  switchTo,
  addJob,
}: {
  /** Admins and recruiters add jobs: the empty state then offers the one "Add a job" button. */
  addJob?: boolean;
  jobs: JobCard[];
  demo: DemoWorkspace | null;
  switchTo: (workspaceId: string) => Promise<void>;
}) {
  const t = useTranslations('desk.simple');
  const addJobLabel = useTranslations('desk')('addJob');
  return (
    <section aria-labelledby="your-jobs">
      <Card flush>
        <CardHead id="your-jobs" level={2} title={t('jobs')} />
        {jobs.length === 0 ? (
          <Empty
            title={t('noJobs')}
            action={
              addJob && (
                <Link href="/app/jobs/new" className={buttonClassName('primary')}>
                  {addJobLabel}
                </Link>
              )
            }
          >
            {t('noJobsBody')}
          </Empty>
        ) : (
          <ul>
            {jobs.slice(0, RAIL_JOBS).map((job) => (
              <Row key={job.jobId} job={job} />
            ))}
          </ul>
        )}
        {jobs.length > RAIL_JOBS && (
          <p className="border-t border-border px-6 py-2">
            <Link href="/app/jobs" className="inline-flex min-h-11 items-center font-bold underline underline-offset-2">
              {t('allJobs', { count: jobs.length })}
            </Link>
          </p>
        )}
        {jobs.length === 0 && demo && (
          <form action={switchTo.bind(null, demo.workspaceId)} className="px-6 pb-6 text-center">
            <button
              type="submit"
              className="inline-flex min-h-11 cursor-pointer items-center text-body font-bold text-text underline underline-offset-2"
            >
              {t('demoWorkspace', { name: demo.name })}
            </button>
          </form>
        )}
      </Card>
    </section>
  );
}
