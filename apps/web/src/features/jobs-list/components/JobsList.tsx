'use client';
// Deviation (AIV-P1-357): below 640 px the table is a stack of cards (DataTable `stackBelow`), which no artboard draws: the job title heads the card, a link over the whole card, and the next action is its last, 44 px button.
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.
// Deviation (AIV-P1-478): a closed job's next action is "Reopen job", opening the job where its header reopens it; no
// artboard draws a closed row.
// Deviations from the Roles artboard (AIV-P1-283), so the list agrees with the job header and My desk:
// - Stage is the job header's current step ("Bring in candidates", "Round 1", "Decision"), not the artboard's
//   "Collecting evidence" or "Round 1 interviews";
// - "Evidence found" is the assessed candidates with a backed competency, "3 of 11" with Observed, not a percentage;
// - "Needs your action" counts My desk's cards for the listed jobs, not the jobs that need action;
// - under "Assessed", the highest score in the one notation, "Highest 68 of 100" with "up to 84 if claims hold", or
//   "No one assessed yet" (AIV-P1-328), which the artboard does not draw.

import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import {
  buttonClassName,
  DataTable,
  FilterTabs,
  Label,
  Select,
  StatusBadge,
  UploadIcon,
  NotAvailable,
  type DataTableColumn,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { formatScore } from '@/features/ranking/domain/score.ts';
import {
  JOB_FILTERS,
  jobHref,
  parseFilter,
  rowButton,
  rubricLabel,
  type ClientOption,
  type JobFilter,
  type JobRow,
} from '../domain/jobsList.ts';

export type JobsListView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      rows: JobRow[];
      total: number;
      filter: JobFilter;
      counts: Record<JobFilter, number>;
      onFilterChange: (filter: JobFilter) => void;
      /** An agency's clients for the Client column and filter; null for an in-house team (AIV-P1-056). */
      clients: ClientOption[] | null;
      /** The chosen client's id; '' is every job. */
      client: string;
      onClientChange: (client: string) => void;
    };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<JobRow>, 'header'> & { id: keyof Messages['jobsList']['columns'] })[] = [
  { id: 'job', cell: (row) => <JobCell row={row} /> },
  { id: 'client', cell: (row) => <ClientCell row={row} /> },
  { id: 'hiringOwner', cell: (row) => <OwnerCell row={row} /> },
  { id: 'stage', cell: (row) => <StageCell row={row} /> },
  { id: 'assessed', cell: (row) => <AssessedCell row={row} /> },
  { id: 'coverage', cell: (row) => <CoverageCell row={row} /> },
  { id: 'rubric', cell: (row) => <RubricCell row={row} /> },
  { id: 'nextAction', cell: (row) => <NextActionCell row={row} /> },
];
const BASIS_COLUMNS = new Set(['assessed', 'coverage']);
// The next action as the row's button, for admins and recruiters.
const actionCell = (row: JobRow) => <NextActionButton row={row} />;

/**
 * Every job, where it stands and what it needs (AIV-P1-006). Every figure shows its basis (AGENTS.md 1.7).
 * Deviations from the Roles artboard (AIV-P1-165): for admins and recruiters the next action is the row's one button
 * ("Approve the rubric", or "Add CVs" on an approved job), not a line of text with "Import candidates" under it; a
 * count of zero reads "0" with no basis chip, since nothing was observed yet. The "Closed" filter is not on the artboard
 * (AIV-P1-206): closed jobs leave every other filter and are listed there.
 */
export function JobsList({ view, canImport = false }: { view: JobsListView; canImport?: boolean }) {
  const t = useTranslations('jobsList');
  const tc = useTranslations('tableCards');
  const agency = view.status === 'ready' && view.clients !== null;
  const columns = cells
    .filter((column) => agency || column.id !== 'client')
    .map((column) => ({
      ...column,
      header: t(`columns.${column.id}`),
      // The basis is said once, in the header; the cells hold only the number (AIV-P1-383).
      ...(BASIS_COLUMNS.has(column.id) && { basis: { kind: 'observed' as const, label: t('observed') } }),
      cell: canImport && column.id === 'nextAction' ? actionCell : column.cell,
    }));

  return (
    <div className="flex flex-col gap-4">
      {view.status === 'ready' && view.clients && view.clients.length > 0 && (
        <div className="flex max-w-xs flex-col gap-1">
          <Label htmlFor="jobs-client-filter">{t('clientFilter')}</Label>
          <Select
            id="jobs-client-filter"
            value={view.client}
            onChange={(event) => view.onClientChange(event.target.value)}
          >
            <option value="">{t('allClients')}</option>
            {view.clients.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {view.status === 'ready' && view.total > 0 && (
        <FilterTabs
          label={t('filterLabel')}
          tabs={JOB_FILTERS.map((filter) => ({
            value: filter,
            label: t(`filters.${filter}`),
            count: view.counts[filter],
          }))}
          value={view.filter}
          onValueChange={(value) => view.onFilterChange(parseFilter(value))}
        />
      )}
      <DataTable
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'job',
          ...(canImport && { action: 'nextAction' }),
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={view.status === 'ready' ? view.rows : []}
        getRowId={(row) => row.id}
        emptyMessage={view.status === 'ready' && view.total > 0 ? t('emptyFiltered') : t('empty')}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
      />
    </div>
  );
}

function JobCell({ row }: { row: JobRow }) {
  return (
    <>
      {/* jobHref builds the path from the job id, which typed routes cannot check. */}
      <Link href={jobHref(row) as Route} className="font-semibold text-text underline-offset-2 hover:underline">
        {row.title}
      </Link>
      {(row.team || row.location) && (
        <span className="block text-meta text-text-2">{[row.team, row.location].filter(Boolean).join(' · ')}</span>
      )}
    </>
  );
}

function ClientCell({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  return row.client ?? t('ourTeam');
}

function OwnerCell({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  return row.hiringOwner ?? t('noHiringOwner');
}

/** The job header's current step (AIV-P1-283), so the two never disagree; a closed job reads "Closed". */
function StageCell({ row }: { row: JobRow }) {
  const t = useTranslations();
  if (row.stage === 'closed') return t('jobsList.stage.closed');
  if (!row.step) return t('jobsList.stage.allDone');
  if (row.step === 'interviews' && row.round) return row.round.name ?? t('interviews.roundNumber', { n: row.round.n });
  return t(`jobHeader.stages.${row.step}`);
}

/** A count; its basis is in the column header. */
function Figure({ value }: { value: number }) {
  const t = useTranslations('jobsList');
  return <span className="tabular-nums">{t('count', { count: value })}</span>;
}

/** The count assessed and, where My desk reads it, the highest score in the one notation (AIV-P1-328). */
// shortcut: the score is words, not the bar, so eight columns still fit 1280 px, and a job My desk has no card for (a
// closed job) shows the count alone; draw the bar and read closed jobs' rankings if pilot recruiters ask for them there.
function AssessedCell({ row }: { row: JobRow }) {
  const t = useTranslations();
  const top = row.best && formatScore(t, row.best);
  return (
    <>
      <Figure value={row.assessed} />
      {row.best !== undefined && (
        <span className="block text-meta text-text-2">
          {top ? t('jobsList.topScore', { score: top.scale }) : t('desk.simple.noBest')}
          {top?.upTo && <span className="block">{top.upTo}</span>}
        </span>
      )}
    </>
  );
}

/** "3 of 11": the assessed candidates with a backed competency; none assessed is an em dash (the header says Observed). */
function CoverageCell({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  if (!row.rubric.approved) return <span className="text-text-2">{t('coverageAfterApproval')}</span>;
  if (row.assessed === 0) return <NotAvailable label={t('notYetAvailable')} />;
  return <span className="tabular-nums">{t('backedOf', { backed: row.backed, assessed: row.assessed })}</span>;
}

function RubricCell({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  return (
    <StatusBadge
      status={row.rubric.approved ? 'supported' : 'needsValidation'}
      label={t(`rubric.${rubricLabel(row.rubric)}`)}
    />
  );
}

function NextActionButton({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  const page = rowButton(row);
  if (!page) return <NextActionCell row={row} />;
  return (
    // jobPageHref builds the path from the job id, which typed routes cannot check.
    // A closed job reopens from its header, on any of its pages (AIV-P1-478).
    <Link
      href={jobPageHref(row.id, page === 'reopen' ? 'rubric' : page) as Route}
      className={buttonClassName('secondary', 'compact')}
    >
      {page === 'import' && <UploadIcon className="size-3.5" />}
      {t(page === 'import' ? 'import' : page === 'reopen' ? 'reopen' : 'nextAction.approve_rubric')}
    </Link>
  );
}

function NextActionCell({ row: { nextAction, next } }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  const desk = useTranslations('desk.simple');
  if (next) return 'count' in next ? desk(next.kind, { count: next.count }) : desk(next.kind);
  if (!nextAction) return <NotAvailable label={t('notYetAvailable')} />;
  return nextAction.kind === 'chase_evidence'
    ? t('nextAction.chase_evidence', { count: nextAction.count })
    : t(`nextAction.${nextAction.kind}`);
}
