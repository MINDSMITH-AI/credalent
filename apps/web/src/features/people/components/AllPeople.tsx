'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  ArchiveIcon,
  BulkActionBar,
  Button,
  buttonClassName,
  Chip,
  IconButton,
  IconChip,
  DataTable,
  PeopleIcon,
  SegmentedControl,
  Toolbar,
  ToolbarSearch,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import { Archive, ArchiveRestore } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import type { AllPeopleRow, AllPeopleView, Place } from '../domain/allPeople.ts';
import type { ArchiveMode, ArchiveView } from '../domain/archive.ts';
import { ArchiveDialog } from './ArchiveDialog.tsx';

// AIV-P2-139: Candidates, "All people". It has no artboard; it keeps the People artboard's table and header
// (docs/01-design/artboards/People.dc.html). Deviations, each for a rule or a later ticket:
// - no score, rank, "At the needed level" or "Next step": a score belongs to one job's scoring guide (AGENTS.md 1.5);
// - rows are ordered by first arrival, newest first, not by latest arrival: the person and their applications live in two
//   modules, so a page cannot be ordered by a figure of the other; the latest arrival is shown beside it;
// - with more than two jobs, two show and "In N jobs" opens the rest (a native disclosure, as in the live view);
// - the name opens the profile of the person's newest job; a person on no job has no profile to open, so no link;
// AIV-P2-140 adds, with no artboard: the "Active" / "Archived" filter beside the search, a tick per row with the shared
// bulk bar (a page is 50, the most one confirm takes), an "Archive" or "Restore" button per row, who archived a person, when and why under their name,
// and "Was archived on …" once a new application brought them back.
// AIV-P1-475 adds, with no artboard: a job that shares its title with another reads with its team or creation date,
// "QA Automation Engineer · Payments platform", so two same-named rows can be told apart.

const cells: (Omit<DataTableColumn<AllPeopleRow>, 'header'> & {
  id: 'person' | 'where' | 'firstArrived' | 'latestArrival';
})[] = [
  { id: 'person', cell: (row) => <PersonCell row={row} /> },
  { id: 'where', cell: (row) => <WhereCell row={row} /> },
  { id: 'firstArrived', cell: (row) => <DateCell at={row.firstArrived} /> },
  { id: 'latestArrival', cell: (row) => <DateCell at={row.latestArrival} /> },
];

const target = (row: AllPeopleRow) => ({ id: row.personId, name: row.name });

const actionCell = (mode: ArchiveMode, onPreview: ArchiveView['onPreview']) => (row: AllPeopleRow) => (
  <ActionCell row={row} mode={mode} onPreview={onPreview} />
);

function ActionCell({
  row,
  mode,
  onPreview,
}: {
  row: AllPeopleRow;
  mode: ArchiveMode;
  onPreview: ArchiveView['onPreview'];
}) {
  const t = useTranslations('people');
  return (
    <IconButton
      label={t(`archive.${mode}`)}
      aria-label={t(`archive.${mode}Name`, { name: row.name ?? t('all.unnamed') })}
      icon={
        mode === 'restore' ? (
          <ArchiveRestore aria-hidden="true" className="size-4" />
        ) : (
          <Archive aria-hidden="true" className="size-4" />
        )
      }
      onClick={() => void onPreview(mode, [target(row)])}
    />
  );
}

/** Everyone in the workspace, one row per person, a page of 50 at a time; archived people under their own filter. */
export function AllPeople({
  view,
  archive,
  show,
}: {
  view: AllPeopleView;
  archive: ArchiveView;
  /** Which of Candidates' two views, the page's switch. */
  show?: ReactNode;
}) {
  const t = useTranslations('people');
  const mode: ArchiveMode = view.archived ? 'restore' : 'archive';
  const rows = view.status === 'ready' ? view.data.rows : [];
  const columns = [
    ...cells.map((column) => ({ ...column, header: t(`all.columns.${column.id}`) })),
    {
      id: 'action',
      header: t(`archive.${mode}`),
      cell: actionCell(mode, archive.onPreview),
      actions: true,
    },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Toolbar
        label={t('filterLabel')}
        end={
          <>
            <ToolbarSearch
              label={t('all.searchLabel')}
              autoComplete="off"
              value={view.query}
              onChange={(event) => view.onQueryChange(event.target.value)}
            />
            {show}
            <SegmentedControl
              legend={<span className="sr-only">{t('archive.show.legend')}</span>}
              value={view.archived ? 'archived' : 'active'}
              onValueChange={(next) => view.onArchivedChange(next === 'archived')}
              options={[
                { value: 'active', label: t('archive.show.active') },
                { value: 'archived', label: t('archive.show.archived') },
              ]}
            />
          </>
        }
      />
      <ArchiveDialog view={archive} />
      <BulkActionBar<{ ids: readonly string[] }>
        label={t('archive.bulkLabel')}
        selectedIds={view.selectedIds}
        selectedLabel={t('archive.selected', { count: view.selectedIds.length })}
        actions={[
          {
            id: mode,
            label: t(`archive.${mode}`),
            preview: (ids: readonly string[]) => ({ ids }),
          },
        ]}
        onPreview={({ ids }) =>
          void archive.onPreview(mode, rows.filter((row) => ids.includes(row.personId)).map(target))
        }
      />
      <DataTable
        caption={t('all.caption')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.personId}
        selection={{
          selectedIds: view.selectedIds,
          onSelectedIdsChange: view.onSelectedIdsChange,
          allLabel: t('archive.selectAll', { count: rows.length }),
          rowLabel: (row) => t('archive.selectRow', { name: row.name ?? t('all.unnamed') }),
        }}
        emptyMessage={
          view.searched ? (
            t('all.noMatch')
          ) : view.archived ? (
            t('archive.none')
          ) : (
            <span className="flex flex-col items-start gap-3">
              {t('all.empty')}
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
        {...(view.status === 'ready' && view.data.total > 0 && { footer: <Footer view={view} /> })}
      />
    </div>
  );
}

function Footer({ view }: { view: AllPeopleView }) {
  const t = useTranslations('people.all');
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ValueBasis basis="observed" label={t('observed')} />
      <span>{t('total', { count: view.data.total })}</span>
      <nav aria-label={t('pageLabel')} className="ms-auto flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={view.page === 0} onClick={() => view.onPage(view.page - 1)}>
          {t('previous')}
        </Button>
        <span aria-live="polite">{t('range', { page: view.page + 1, pages: view.pages })}</span>
        <Button variant="secondary" disabled={view.page + 1 >= view.pages} onClick={() => view.onPage(view.page + 1)}>
          {t('next')}
        </Button>
      </nav>
    </div>
  );
}

function PersonCell({ row }: { row: AllPeopleRow }) {
  const t = useTranslations('people');
  const name = row.name ?? t('all.unnamed');
  const [newest] = row.places;
  return (
    <>
      {newest ? (
        // profileHref builds the path from opaque ids, which typed routes cannot check.
        <Link
          href={profileHref(row.personId, newest.jobId) as Route}
          className="font-bold text-text underline-offset-2 hover:underline"
        >
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
      {row.archived && (
        <>
          <IconChip icon={<ArchiveIcon />} label={t('archive.badge')} className="ms-2" />
          <span className="block text-meta text-text-2">
            {t('archive.archivedLine', {
              by: row.archived.by ?? t('archive.someone'),
              at: row.archived.at,
              reason: row.archived.reason,
            })}
          </span>
        </>
      )}
      {row.wasArchivedAt && (
        <span className="block text-meta text-text-2">{t('archive.wasArchived', { at: row.wasArchivedAt })}</span>
      )}
    </>
  );
}

const SHOWN = 2;

function WhereCell({ row }: { row: AllPeopleRow }) {
  const t = useTranslations('people.all');
  if (row.places.length === 0) return <span className="text-text-2">{t('noJob')}</span>;
  const more = row.places.slice(SHOWN);
  return (
    <>
      <ul className="flex flex-col gap-1">
        {row.places.slice(0, SHOWN).map((place) => (
          <li key={place.jobId}>
            <PlaceLine place={place} />
          </li>
        ))}
      </ul>
      {more.length > 0 && (
        <details className="text-meta text-text-2">
          <summary className="min-h-11 cursor-pointer py-2 pointer-coarse:min-h-11">
            <Chip tone="info" icon={<PeopleIcon />}>
              {t('inJobs', { count: row.places.length })}
            </Chip>
          </summary>
          <ul className="mt-1 flex flex-col gap-1">
            {more.map((place) => (
              <li key={place.jobId}>
                <PlaceLine place={place} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function PlaceLine({ place }: { place: Place }) {
  const t = useTranslations('people.all');
  const { apart, jobTitle } = place;
  const job = !apart
    ? jobTitle
    : 'team' in apart
      ? t('jobTeam', { job: jobTitle, team: apart.team })
      : t('jobCreated', { job: jobTitle, date: apart.createdAt });
  if (place.kind === 'pool') return t('pool', { job });
  if (place.kind === 'closed') return t('closed', { job });
  return t('place', { job, stage: t(`stages.${place.stage}`) });
}

function DateCell({ at }: { at: Date | null }) {
  const t = useTranslations('people.all');
  return at ? t('date', { at }) : <span className="text-text-2">{t('noJob')}</span>;
}
