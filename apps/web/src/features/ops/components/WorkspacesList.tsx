'use client';

import type { Messages } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, DataTable, IconButton, Input, Label, ValueBasis, type DataTableColumn } from '@credalent/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<WorkspaceRow>, 'header' | 'basis'> & { id: ColumnId; observed?: true })[] = [
  { id: 'workspace', cell: (row) => <NameCell row={row} /> },
  { id: 'type', cell: (row) => <TypeCell row={row} /> },
  { id: 'created', cell: (row) => <CreatedCell row={row} /> },
  { id: 'members', numeric: true, cell: (row) => <Count value={row.activeMembers} /> },
  { id: 'jobs', numeric: true, cell: (row) => <Count value={row.jobs} /> },
  { id: 'aiToday', numeric: true, observed: true, cell: (row) => <AiTodayCell row={row} /> },
  { id: 'status', cell: (row) => <WorkspaceStatus status={row.status} /> },
];

/**
 * Every workspace's platform facts, newest first, 50 per page (AIV-P2-036). Never a member or candidate.
 * "Observed" is stated once in the AI column's header (AIV-P1-390, D-26); a row only says "Not yet available" when its
 * usage could not be read. Under 640 px each workspace is a card (AIV-P1-359): its name first, a labelled line per
 * column, status included (the row has no action). Deviations from AWorkspaces: no billing, plan or health columns and no row selection (those
 * screens are not built); the row's second line adds the short id and the creator (D-32).
 */
export function WorkspacesList({ search, table }: WorkspacesListView) {
  const t = useTranslations('ops.workspaces');
  const timeZone = useTimeZone();
  const tc = useTranslations('tableCards');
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
            className="flex max-w-xl flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              search.onSearch();
            }}
          >
            <div className="flex min-w-60 grow flex-col gap-1.5">
              <Label htmlFor="ops-workspace-search">{t('searchLabel')}</Label>
              <Input
                id="ops-workspace-search"
                type="search"
                maxLength={100}
                value={search.query}
                onChange={(event) => search.onQueryChange(event.target.value)}
              />
            </div>
            <Button type="submit" variant="primary">
              {t('search')}
            </Button>
          </form>
        </search>
      )}
      {ready && (ready.filter.status || ready.filter.sort === 'ai') && <FilterLine {...ready.filter} />}
      <DataTable
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'workspace',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={ready?.rows ?? []}
        getRowId={(row) => row.id}
        emptyMessage={ready?.searched ? t('noMatch', { query: ready.searched }) : t('empty')}
        loading={table.status === 'loading'}
        loadingLabel={t('loading')}
        {...(table.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: table.onRetry },
        })}
        footer={ready && ready.pageCount > 1 && <Pager {...ready} />}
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
      <Link href="/ops/workspaces" className="font-medium text-text underline underline-offset-2">
        {t('showAll')}
      </Link>
    </p>
  );
}

function Pager({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (page: number) => void }) {
  const t = useTranslations('ops.workspaces');
  return (
    <>
      <span>{t('pages', { page, count: pageCount })}</span>
      <span className="flex gap-2">
        {/* Icon buttons, their words in a tooltip and the name (AIV-P1-319). */}
        <IconButton
          label={t('previous')}
          icon={<ChevronLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        />
        <IconButton
          label={t('next')}
          icon={<ChevronRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        />
      </span>
    </>
  );
}

function NameCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces');
  return (
    <>
      {/* No prefetch: opening a workspace is recorded on the server (ADR-012), so only a real visit may render it. */}
      <Link
        href={workspaceHref(row.id)}
        prefetch={false}
        className="font-semibold text-text underline-offset-2 hover:underline"
      >
        {row.name}
      </Link>
      {row.synthetic && <SyntheticBadge className="ms-2" />}
      {/* Two workspaces can share a name: the short id and the creator tell them apart (D-32). */}
      <span className="mt-0.5 block text-meta text-text-2">
        {t('identity', { id: shortId(row.id), creator: row.creator ?? t('noCreator') })}
      </span>
    </>
  );
}

function TypeCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces.type');
  return <span className="whitespace-nowrap">{t(row.type)}</span>;
}

function CreatedCell({ row }: { row: WorkspaceRow }) {
  const t = useTranslations('ops.workspaces');
  return <span className="whitespace-nowrap">{t('createdOn', { value: row.createdAt })}</span>;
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
