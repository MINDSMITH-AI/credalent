'use client';

import type { Messages } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, DataTable, Pager, Toolbar, ToolbarSearch, ValueBasis, type DataTableColumn } from '@credalent/ui';
import Link from 'next/link';
import {
  shortId,
  workspaceHref,
  type WorkspaceRow,
  type WorkspaceSearch,
  type WorkspacesListView,
} from '../domain/workspaces.ts';
import { SyntheticBadge, WorkspaceStatus } from './WorkspaceBadges.tsx';

type WorkspacesFilter = Pick<WorkspaceSearch, 'status' | 'sort'>;

type ColumnId = keyof Messages['ops']['workspaces']['columns'];

/** `twin`: another workspace shown has the same name. */
type Shown = WorkspaceRow & { twin: boolean };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Shown>, 'header' | 'basis'> & { id: ColumnId; observed?: true })[] = [
  { id: 'workspace', nowrap: true, cell: (row) => <NameCell row={row} /> },
  { id: 'type', nowrap: true, cell: (row) => <TypeCell row={row} /> },
  { id: 'created', nowrap: true, cell: (row) => <CreatedCell row={row} /> },
  { id: 'members', numeric: true, nowrap: true, cell: (row) => <MembersCell row={row} /> },
  { id: 'jobs', numeric: true, nowrap: true, cell: (row) => <Count value={row.jobs} /> },
  { id: 'aiToday', numeric: true, nowrap: true, observed: true, cell: (row) => <AiTodayCell row={row} /> },
  { id: 'status', nowrap: true, cell: (row) => <WorkspaceStatus workspace={row} /> },
];

/**
 * Every workspace's platform facts, newest first, 10 per page (AIV-P2-036). Never a member or candidate.
 * "Observed" is stated once in the AI column's header (AIV-P1-390, D-26); a row only says "Not yet available" when its
 * usage could not be read. Under 640 px each workspace is a card (AIV-P1-359): its name first, a labelled line per
 * column, status included (the row has no action). Deviations from AWorkspaces: no billing, plan or health columns and no row selection (those
 * screens are not built); the header's count is of running trials only; a trial is the badge in the status column, with its places
 * as "N of M" in the members column (the artboard's plan column is not built); a name two shown rows share adds the
 * short id.
 */
export function WorkspacesList({ search, table }: WorkspacesListView) {
  const t = useTranslations('ops.workspaces');
  const timeZone = useTimeZone();
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const columns = cells.map(({ observed, ...column }) => ({
    ...column,
    header: t(`columns.${column.id}`, { timeZone: zoneLabel(timeZone) }),
    ...(observed && { basis: { kind: 'observed' as const, label: t('ai.observed') } }),
  }));
  const ready = table.status === 'ready' ? table : null;

  return (
    <div className="flex flex-col gap-4">
      {search && (
        <search>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              search.onSearch();
            }}
          >
            <Toolbar
              label={t('searchLabel')}
              end={
                <>
                  <ToolbarSearch
                    label={t('searchLabel')}
                    // The label is cut off in the box; the placeholder is a part of it that fits.
                    placeholder={t('searchPlaceholder')}
                    maxLength={100}
                    value={search.query}
                    onChange={(event) => search.onQueryChange(event.target.value)}
                  />
                  <Button type="submit" variant="secondary">
                    {t('search')}
                  </Button>
                </>
              }
            />
          </form>
        </search>
      )}
      {ready && (ready.filter.status || ready.filter.sort === 'ai') && <FilterLine {...ready.filter} />}
      <DataTable
        fill
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'workspace',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={(ready?.rows ?? []).map((row, _, all) => ({
          ...row,
          twin: all.some((r) => r.id !== row.id && r.name === row.name),
        }))}
        getRowId={(row) => row.id}
        emptyMessage={ready?.searched ? t('noMatch', { query: ready.searched }) : t('empty')}
        loading={table.status === 'loading'}
        loadingLabel={t('loading')}
        {...(table.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: table.onRetry },
        })}
        footer={
          ready &&
          ready.pageCount > 1 && (
            <Pager
              page={ready.page - 1}
              pages={ready.pageCount}
              onPage={(p) => ready.onPage(p + 1)}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: ready.page, pages: ready.pageCount })}
            />
          )
        }
      />
    </div>
  );
}

// The console home's filter or sort (AIV-P2-051), said in words with the way back to the full list.
function FilterLine({ status, sort }: WorkspacesFilter) {
  const t = useTranslations('ops.workspaces');
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-text-2">
      {status && <span>{t('filteredBy', { status: t(`status.${status}`) })}</span>}
      {sort === 'ai' && <span>{t('sortedByAi')}</span>}
      <Link href="/ops/workspaces" className="font-normal text-text underline underline-offset-2">
        {t('showAll')}
      </Link>
    </p>
  );
}

function NameCell({ row }: { row: Shown }) {
  const t = useTranslations('ops.workspaces');
  return (
    <>
      {/* No prefetch: opening a workspace is recorded on the server (ADR-012), so only a real visit may render it. */}
      <Link
        href={workspaceHref(row.id)}
        prefetch={false}
        title={t('identity', { id: shortId(row.id) })}
        className="font-bold text-text underline-offset-2 hover:underline"
      >
        {row.name}
      </Link>
      {row.synthetic && <SyntheticBadge className="ms-2" />}
      {/* Two workspaces can share a name: the short id tells them apart. No creator here: ADR-012 point 6. On the
          name's line, as a closed row is one line (AGENTS.md 4), and only where it is needed: on every row it pushed
          Status out of a 1288 px window. The link's tooltip has it on every row. */}
      {row.twin && <span className="ms-2 text-meta text-text-2">{t('identity', { id: shortId(row.id) })}</span>}
    </>
  );
}

function TypeCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces.type');
  return <>{t(row.type)}</>;
}

function CreatedCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces');
  return <>{t('createdOn', { value: row.createdAt })}</>;
}

// A running trial's places taken by members, of its places (AIV-P5-056): hiring owners and interviewers use none.
function MembersCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces');
  return row.trial?.seats ? (
    t('membersOf', { count: row.trial.used, seats: row.trial.seats })
  ) : (
    <Count value={row.activeMembers} />
  );
}

function Count({ value }: { value: number }) {
  const t = useTranslations('ops.workspaces');
  return <>{t('count', { count: value })}</>;
}

// Today's AI tokens (AIV-P2-038; "Observed" is in the column header): the number, or "Not yet available" when the store could not be read.
function AiTodayCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces');
  return row.ai ? (
    t('count', { count: row.ai.days[0]?.tokens ?? 0 })
  ) : (
    <ValueBasis basis="not-available" label={t('ai.notAvailable')} />
  );
}
