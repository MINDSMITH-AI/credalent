// Pilot-Jobs artboard (docs/01-design/artboards/Pilot-Jobs.dc.html), AIV-P1-670. Deviations:
// - The artboard's shell (pilot nav of Jobs and Candidates, top search, "Ask Credalent") is not ported: it is not this ticket.
// - The funnel is three figures in a local <dl>, not the shared Pipeline: Pipeline is four linked stages, and these three are
//   not links. Each figure's basis is stated once, as "Observed"; a draft reads "Not yet available" with a dash, never 0.
// - The summary line shows the highest backed score from My desk's card. The artboard's "Two candidates miss a must-have" is
//   left out: the row holds no must-have gap count, and nothing is invented (AGENTS.md 1.7).
// - The title is the card's link (to the ranking, or the scoring guide before approval); the card's one action is a
//   secondary button, so "Add a job" stays the page's one primary.
// - An open job with no CVs shows "Add CVs" only to those who may import; a hiring owner or interviewer gets "See shortlist".
// - "Finish job" opens the job's scoring guide page (where its drafted competencies and skill tags are), not Add a job again:
//   the draft is already a saved job.
// - Not shown, by the ticket: stage, hiring owner, client filter, search and the pace chip of the earlier cards.
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card, Chip, ValueBasis, type ChipTone } from '@credalent/ui';
import { ArrowRight, CircleCheck, Lock, PencilLine } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { formatScore } from '@/features/ranking/domain/score.ts';
import {
  actionOf,
  type CardAction,
  awaitingOf,
  funnelOf,
  INTERVIEW_TABS,
  interviewCountsOf,
  interviewsHref,
  jobHref,
  statusOf,
  summaryOf,
  type InterviewTab,
  type JobRow,
  type JobStatus,
} from '../domain/jobsList.ts';

const STATUS: Record<JobStatus, { tone: ChipTone; icon: typeof CircleCheck }> = {
  open: { tone: 'ok', icon: CircleCheck },
  draft: { tone: 'neutral', icon: PencilLine },
  closed: { tone: 'neutral', icon: Lock },
};
const FIGURES = ['cvs', 'assessed', 'shortlisted'] as const;
// Each tab's count in the row's interview counts.
const COUNT_OF = {
  'to-schedule': 'toSchedule',
  upcoming: 'upcoming',
  'scorecards-due': 'scorecardsDue',
} as const satisfies Record<InterviewTab, string>;
// The card's one action: where it goes (AIV-P1-670, AIV-P1-711).
const ACTION_HREF: Record<CardAction, (id: string) => string> = {
  finish: (id) => jobPageHref(id, 'rubric'),
  addCvs: (id) => jobPageHref(id, 'import'),
  openScorecard: (id) => interviewsHref(id, 'scorecards-due'),
  schedule: (id) => interviewsHref(id, 'to-schedule'),
  shortlist: (id) => `/app/jobs/${id}/candidates`,
};

/** One job as its card: status, where it is, how far it has got, and the one thing to do next. */
export function JobCard({ row, canImport }: { row: JobRow; canImport: boolean }) {
  const t = useTranslations('jobsList');
  const status = statusOf(row);
  const StatusIcon = STATUS[status].icon;
  const figures = funnelOf(row);
  const action = actionOf(row, canImport);
  const chips = [row.client ?? row.team, row.location, row.workMode && t(`workMode.${row.workMode}`)].filter(Boolean);
  return (
    <Card
      as="article"
      className="row-span-6 grid grid-rows-subgrid"
      contentClassName="row-span-6 grid grid-rows-subgrid gap-y-4"
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 wrap-anywhere font-display text-section text-text">
          {/* jobHref builds the path from the job id, which typed routes cannot check. */}
          <Link href={jobHref(row) as Route} className="underline-offset-2 hover:underline">
            {row.title}
          </Link>
        </h2>
        <Chip tone={STATUS[status].tone} icon={<StatusIcon aria-hidden="true" />}>
          {t(`status.${status}`)}
        </Chip>
      </div>
      {/* Always one element, so the card keeps its five rows with no tags. */}
      <ul className="flex flex-wrap content-start gap-2" aria-label={chips.length > 0 ? t('detailsLabel') : undefined}>
        {chips.map((chip, i) => (
          <li key={`${i}-${chip}`}>
            <Chip>{chip}</Chip>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <dl className="grid grid-cols-[1fr_1fr_auto] gap-2">
          {FIGURES.map((figure, i) => (
            <div
              key={figure}
              className="flex flex-col items-center gap-0.5 rounded-control bg-surface-subtle px-1 py-2"
            >
              <dd className="order-first text-card font-bold tabular-nums text-text">
                {figures?.[i] ?? (
                  <>
                    <span aria-hidden="true">{t('dash')}</span>
                    <span className="sr-only">{t('notYetAvailable')}</span>
                  </>
                )}
              </dd>
              <dt className="text-caption whitespace-nowrap text-text-2">{t(`funnel.${figure}`)}</dt>
            </div>
          ))}
        </dl>
        {figures && <ValueBasis basis="observed" label={t('observed')} />}
        {/* The one "People with evidence" figure of the Value dashboard, for a screen reader and the value-agrees spec. */}
        {figures && row.assessed > 0 && (
          <p className="sr-only">{t('evidenceFound', { backed: row.backed, assessed: row.assessed })}</p>
        )}
      </div>
      {/* Awaiting review is a plain figure; each interview count links to that job's Interviews tab (AIV-P1-711). */}
      <dl className="grid grid-cols-2 gap-2 text-meta">
        <Count label={t('interviews.awaiting')} value={awaitingOf(row)} />
        {INTERVIEW_TABS.map((tab) => (
          <Count
            key={tab}
            label={t(`interviews.${tab}`)}
            value={interviewCountsOf(row)?.[COUNT_OF[tab]] ?? null}
            // A job with no interview reads a plain 0: there is nothing to open.
            {...(row.interviews && { href: interviewsHref(row.id, tab) })}
          />
        ))}
      </dl>
      <p className="min-h-5.5 text-body text-text-2">
        <Summary row={row} />
      </p>
      <div className="flex items-end justify-end">
        <Link href={ACTION_HREF[action](row.id) as Route} className={buttonClassName('secondary')}>
          {t(`action.${action}`)}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </Card>
  );
}

/** One labelled figure; null is "Not yet available", never 0 (AGENTS.md 1.7). */
function Count({ label, value, href }: { label: string; value: number | null; href?: string }) {
  const t = useTranslations('jobsList');
  const text =
    value === null ? (
      <>
        <span aria-hidden="true">{t('dash')}</span>
        <span className="sr-only">{t('notYetAvailable')}</span>
      </>
    ) : (
      value
    );
  return (
    <div className="flex items-baseline gap-2">
      <dd className="order-first font-bold tabular-nums text-text">
        {href && value !== null ? (
          <Link href={href as Route} className="underline underline-offset-2" aria-label={`${value} ${label}`}>
            {text}
          </Link>
        ) : (
          text
        )}
      </dd>
      <dt className="text-text-2">{label}</dt>
    </div>
  );
}

function Summary({ row }: { row: JobRow }) {
  const t = useTranslations();
  const summary = summaryOf(row);
  if (summary.kind === 'top') return t('jobsList.summary.top', { score: formatScore(t, summary.best).scale });
  return t(`jobsList.summary.${summary.kind}`, { count: summary.kind === 'notAssessed' ? summary.count : 0 });
}
