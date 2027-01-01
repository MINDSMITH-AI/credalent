'use client';

import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import {
  Agent,
  buttonClassName,
  Chip,
  DataTable,
  FilterTabs,
  PeopleIcon,
  RowActions,
  Pager,
  type DataTableColumn,
  Toolbar,
  ToolbarSelect,
  ToolbarSearch,
  ValueBasis,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import type { PlanNextView } from '@/features/interviews/domain/interviews.ts';
import { ApartLine, NextActionCell, ScoreCell, StageLine } from '@/features/ranking';
import { shownStage } from '@/features/ranking/domain/ranking.ts';
import { nextAction } from '@/features/ranking/domain/nextAction.ts';
import {
  ALL_JOBS,
  LIVE_PAGE_SIZE,
  onStatusTab,
  stageGroup,
  STAGES,
  type PeopleData,
  type PersonRow,
  type StageGroup,
  type StatusTab,
  unscoredAhead,
} from '../domain/people.ts';

// AIV-P1-516: Candidates (all jobs), ported from R-People (docs/01-design/artboards/R-People.dc.html). Deviations,
// each for a rule, for data Credalent does not hold or for a later ticket:
// - no avatar initials and no "Filter" button: @credalent/ui has no avatar, and the job filter is a labelled Select
//   (the job tabs of AIV-P1-048 became it, so the artboard's "All, Ready, Awaiting evidence" tabs lead);
// - "Awaiting evidence" is a person whose next step is "Request evidence" (the evidence is thin and not yet asked
//   for), not people with an open request; the tab is a gap to close, never a verdict;
// - "Ready" is a person's step to take (invite, record a decision, the decision pack) and "Awaiting evidence" a gap to
//   close; a person whose step is a round to book is in All only. Neither is a verdict (AGENTS.md 1.5);
// - the Pipeline counts where people stand now, not the artboard's running totals (a person is in one stage); "Hired"
//   counts those hired on an open job (AIV-P1-799);
// - the column reads "Score backed by evidence", where the artboard says "Evidence score" (the copy lint's one notation);
// - the artboard's header line counts people and jobs; "Score backed by evidence" is the backed score with its "up to" range, as
//   on every page (AIV-P1-328);
// - the stage is the current interview round ("Round 1 on 20 Nov") else the intake stage, as text (AIV-P2-007),
//   not the artboard's chip; "At the needed level" is not drawn (the profile shows it per competency);
// - "Next step" stays (AIV-P1-332): one rule names each person's real next action, a link to where it is done; the
//   column is not drawn when no row has a step;
// - a person's other jobs open under the "In N jobs" chip in their row (a native disclosure), as before;
// - an interview on a job with no score is also one line under the job shown, which no artboard draws (AIV-P1-776);
// - the Agent strip's suggested question asks Ask Credalent and is drawn only when the member may ask (`onAsk`); no MCP
//   tool name is drawn until the tool it names is confirmed;
// - a pager under the table, 10 people a page (AIV-P1-694), which no artboard draws;
// - the pipeline is a wrapping grid of the stages, not the shared Pipeline's one scrolling row, which cut "Hired" at 200% zoom;
// - the "In a live process / All people" switch (AIV-P2-139) is the page's, above this table.

export type PeopleView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      data: PeopleData;
      job: string;
      tab: StatusTab;
      stage: StageGroup | null;
      /** The job's people before the tab and stage narrow them: the tab counts and the pipeline count these. */
      ofJob: PersonRow[];
      /** The name searched for; it narrows the rows, never the counts. */
      query: string;
      onQueryChange: (query: string) => void;
      /** The shown page of the tab's and stage's people. */
      rows: PersonRow[];
      total: number;
      page: number;
      pages: number;
      onPage: (page: number) => void;
      onTabChange: (tab: string) => void;
      onJobChange: (job: string) => void;
    };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<PersonRow>, 'header'> & { id: keyof Messages['people']['columns'] })[] = [
  { id: 'person', cell: (row) => <PersonCell row={row} /> },
  { id: 'job', cell: (row) => <JobCell row={row} /> },
  { id: 'score', cell: (row) => <ScoreCell row={row.job.row} />, nowrap: true },
  { id: 'stage', cell: (row) => <StageLine row={row.job.row} /> },
  { id: 'nextStep', cell: (row) => <NextActionCell row={row.job.row} jobId={row.job.jobId} /> },
  { id: 'open', cell: (row) => <OpenCell row={row} />, actions: true },
];

const nextStepCell = (planNext: PlanNextView | undefined) => (row: PersonRow) => (
  <NextActionCell row={row.job.row} jobId={row.job.jobId} planNext={planNext} />
);

/** Everyone in a live process, one row per person: the scored first, then furthest along. Ranking orders attention (AGENTS.md 1.5). */
export function People({
  view,
  onAsk,
  show,
  planNext,
}: {
  view: PeopleView;
  onAsk?: ((question: string) => void) | undefined;
  /** Which of Candidates' two views, the page's switch. */
  show?: ReactNode;
  /** Plans the round a row's next step names (AIV-P1-799); the app opens Interviews after. */
  planNext?: PlanNextView;
}) {
  const t = useTranslations('people');
  const tc = useTranslations('tableCards');
  const ready = view.status === 'ready' ? view : null;
  // No row with a step: the column is not drawn (AIV-P1-332).
  const anyNext = ready?.rows.some((row) => nextAction(row.job.row) !== null) ?? false;
  const columns = cells
    .filter((column) => column.id !== 'nextStep' || anyNext)
    .map((column) => ({
      ...column,
      header: t(`columns.${column.id}`),
      ...(column.id === 'nextStep' && { cell: nextStepCell(planNext) }),
    }));
  const people = ready?.data.people.length ?? 0;
  return (
    <div className="flex flex-col gap-6">
      {onAsk && ready && people > 0 && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[{ id: 'waiting', label: t('agent.waiting') }]}
          onSelect={() => onAsk(t('agent.waiting'))}
        />
      )}
      <Toolbar
        label={t('filterLabel')}
        start={
          ready &&
          people > 0 && (
            <FilterTabs
              bare
              label={t('filterLabel')}
              tabs={[
                { value: 'all', label: t('tabs.all'), count: ready.ofJob.length },
                { value: 'ready', label: t('tabs.ready'), count: onStatusTab(ready.ofJob, 'ready').length },
                { value: 'awaiting', label: t('tabs.awaiting'), count: onStatusTab(ready.ofJob, 'awaiting').length },
              ]}
              value={ready.tab}
              onValueChange={ready.onTabChange}
            />
          )
        }
        end={
          <>
            {ready && people > 0 && (
              <ToolbarSearch
                label={t('searchLabel')}
                autoComplete="off"
                value={ready.query}
                onChange={(event) => ready.onQueryChange(event.target.value)}
              />
            )}
            {ready && people > 0 && (
              <ToolbarSelect
                label={t('jobFilter')}
                value={ready.job}
                onValueChange={ready.onJobChange}
                options={[
                  { value: ALL_JOBS, label: t('allJobs') },
                  ...ready.data.jobs.map((job) => ({
                    value: job.id,
                    label: t('jobOption', { title: job.title, count: job.count }),
                  })),
                ]}
              />
            )}
            {show}
          </>
        }
      />
      {ready && people > 0 && <PeoplePipeline view={ready} />}
      <DataTable
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'person',
          action: 'open',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={ready?.rows ?? []}
        getRowId={(row) => row.personId}
        emptyMessage={
          ready?.query.trim() ? (
            t('all.noMatch')
          ) : (
            <span className="flex flex-col items-start gap-3">
              {t('empty')}
              <Link href="/app/jobs/new" className={buttonClassName('secondary')}>
                {t('addJob')}
              </Link>
            </span>
          )
        }
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
        {...(ready && ready.pages > 1 && { footer: <PeopleFooter view={ready} /> })}
      />
    </div>
  );
}

function PeopleFooter({ view }: { view: Extract<PeopleView, { status: 'ready' }> }) {
  const t = useTranslations('people.all');
  const tp = useTranslations('pager');
  return (
    <Pager
      page={view.page}
      pages={view.pages}
      onPage={view.onPage}
      summary={tp('summary', {
        from: view.page * LIVE_PAGE_SIZE + 1,
        to: Math.min(view.total, (view.page + 1) * LIVE_PAGE_SIZE),
        total: view.total,
      })}
      label={t('pageLabel')}
      previousLabel={tp('previous')}
      nextLabel={tp('next')}
      status={tp('status', { page: view.page + 1, pages: view.pages })}
    />
  );
}

const count = (rows: PersonRow[], group: StageGroup) => rows.filter((row) => stageGroup(row) === group).length;

/** Where the shown people stand now. Each stage links to the list narrowed to it. */
function PeoplePipeline({ view }: { view: Extract<PeopleView, { status: 'ready' }> }) {
  const t = useTranslations('people.pipeline');
  const keep = new URLSearchParams();
  if (view.job !== ALL_JOBS) keep.set('job', view.job);
  if (view.tab !== 'all') keep.set('tab', view.tab);
  const kept = keep.size > 0 ? `&${keep}` : '';
  const current = view.stage ? STAGES.indexOf(view.stage) : undefined;
  const basis = useTranslations('insights.basis');
  const stages = STAGES.map((stage) => ({
    label: t(stage),
    count: String(count(view.ofJob, stage)),
    href: `/app/candidates?stage=${stage}${kept}`,
  }));
  return (
    <div className="flex flex-col items-start gap-2">
      <ValueBasis basis="observed" label={basis('observed')} />
      <ol className="grid w-full grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
        {stages.map((stage, i) => (
          <li key={stage.href} className="flex">
            <Link
              href={stage.href as Route}
              aria-current={i === current ? 'step' : undefined}
              className={`flex min-w-0 flex-1 flex-col gap-1 rounded-control px-4 py-3 no-underline ${i === current ? 'bg-brand-subtle text-brand-text' : 'bg-surface-subtle text-text-2'}`}
            >
              <b className={`font-bold tracking-tight tabular-nums text-section ${i === current ? '' : 'text-text'}`}>
                {stage.count}
              </b>
              <span className="text-meta">{stage.label}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PersonCell({ row }: { row: PersonRow }) {
  const t = useTranslations();
  return (
    <>
      {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
      <Link
        href={profileHref(row.personId, row.job.jobId) as Route}
        className="font-bold text-text underline-offset-2 hover:underline"
      >
        {row.job.row.name ?? t('ranking.unnamed')}
      </Link>
      {row.job.row.apart && <ApartLine apart={row.job.row.apart} />}
    </>
  );
}

function OpenCell({ row }: { row: PersonRow }) {
  const t = useTranslations();
  const name = row.job.row.name ?? t('ranking.unnamed');
  return (
    <RowActions
      actions={[
        {
          id: 'open',
          label: t('people.open'),
          name: t('people.openFor', { name }),
          icon: <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />,
          // profileHref builds the path from opaque ids, which typed routes cannot check.
          link: <Link href={profileHref(row.personId, row.job.jobId) as Route}>{t('people.open')}</Link>,
        },
      ]}
    />
  );
}

function JobCell({ row }: { row: PersonRow }) {
  const t = useTranslations();
  // Live applications the list below does not show. Nothing says why: a job that is closed, a saved-for-later application or
  // one not assessed yet are all left out of Candidates (AIV-P1-527).
  const unlisted = row.liveJobs - row.others.length - 1;
  const chip = (
    <Chip tone="info" icon={<PeopleIcon />}>
      {t('people.inJobs', { count: row.liveJobs })}
    </Chip>
  );
  return (
    <>
      <span className="font-bold">{row.job.jobTitle}</span>
      {/* AIV-P1-776: an interview on a job with nothing cited is said without opening "In N jobs". */}
      {unscoredAhead(row).map(({ jobId, jobTitle: job, row: { stage } }) => (
        <span key={jobId} className="block text-meta text-text-2">
          {t('people.otherJobNotScored', { job, stage: t(`ranking.stages.${stage}`) })}
        </span>
      ))}
      {row.liveJobs > 1 &&
        (row.others.length === 0 ? (
          chip
        ) : (
          <details className="text-meta text-text-2">
            <summary className="min-h-11 cursor-pointer py-2 pointer-coarse:min-h-11">{chip}</summary>
            <ul className="mt-1 flex flex-col gap-1">
              {row.others.map(({ jobId, jobTitle: job, row: other }) => (
                <li key={jobId}>
                  {other.score
                    ? t('people.otherJob', {
                        job,
                        stage: t(`ranking.stages.${shownStage(other)}`),
                        backed: other.score.backedScore,
                        upTo: other.score.upperBound,
                      })
                    : t('people.otherJobNotScored', { job, stage: t(`ranking.stages.${shownStage(other)}`) })}
                </li>
              ))}
              {unlisted > 0 && <li>{t('people.notAssessedElsewhere', { count: unlisted })}</li>}
            </ul>
          </details>
        ))}
    </>
  );
}
