'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Chip,
  DataTable,
  Input,
  Label,
  PeopleIcon,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import type { AllPeopleRow, AllPeopleView, Place } from '../domain/allPeople.ts';

// AIV-P2-139: Candidates, "All people". It has no artboard; it keeps the People artboard's table and header
// (docs/01-design/artboards/People.dc.html). Deviations, each for a rule or a later ticket:
// - no score, rank, "At the needed level" or "Next step": a score belongs to one job's scoring guide (AGENTS.md 1.5);
// - rows are ordered by first arrival, newest first, not by latest arrival: the person and their applications live in two
//   modules, so a page cannot be ordered by a figure of the other; the latest arrival is shown beside it;
// - with more than two jobs, two show and "In N jobs" opens the rest (a native disclosure, as in the live view);
// - the name opens the profile of the person's newest job; a person on no job has no profile to open, so no link;
// - no "Archived" filter: AIV-P2-140.

const cells: (Omit<DataTableColumn<AllPeopleRow>, 'header'> & {
  id: 'person' | 'where' | 'firstArrived' | 'latestArrival';
})[] = [
  { id: 'person', cell: (row) => <PersonCell row={row} /> },
  { id: 'where', cell: (row) => <WhereCell row={row} /> },
  { id: 'firstArrived', cell: (row) => <DateCell at={row.firstArrived} /> },
  { id: 'latestArrival', cell: (row) => <DateCell at={row.latestArrival} /> },
];

/** Everyone in the workspace, one row per person, a page of 50 at a time. */
export function AllPeople({ view }: { view: AllPeopleView }) {
  const t = useTranslations('people');
  const columns = cells.map((column) => ({ ...column, header: t(`all.columns.${column.id}`) }));
  const ready = view.status === 'ready';
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-body text-text-2">{t('all.intro')}</p>
      <div className="flex max-w-sm flex-col gap-1.5">
        <Label htmlFor="people-search">{t('all.searchLabel')}</Label>
        <Input
          id="people-search"
          type="search"
          autoComplete="off"
          value={view.query}
          onChange={(event) => view.onQueryChange(event.target.value)}
        />
      </div>
      <DataTable
        caption={t('all.caption')}
        columns={columns}
        rows={ready ? view.data.rows : []}
        getRowId={(row) => row.personId}
        emptyMessage={
          view.searched ? (
            t('all.noMatch')
          ) : (
            <span className="flex flex-col items-start gap-3">
              {t('all.empty')}
              <Link href="/app/jobs/new" className={buttonClassName('secondary')}>
                {t('all.addJob')}
              </Link>
            </span>
          )
        }
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
        {...(ready && view.data.total > 0 && { footer: <Footer view={view} /> })}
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
  const t = useTranslations('people.all');
  const name = row.name ?? t('unnamed');
  const [newest] = row.places;
  // profileHref builds the path from opaque ids, which typed routes cannot check.
  return newest ? (
    <Link
      href={profileHref(row.personId, newest.jobId) as Route}
      className="font-semibold text-text underline-offset-2 hover:underline"
    >
      {name}
    </Link>
  ) : (
    <span className="font-semibold">{name}</span>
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
          <summary className="min-h-10 cursor-pointer py-2 pointer-coarse:min-h-11">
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
  if (place.kind === 'pool') return t('pool', { job: place.jobTitle });
  if (place.kind === 'closed') return t('closed', { job: place.jobTitle });
  return t('place', { job: place.jobTitle, stage: t(`stages.${place.stage}`) });
}

function DateCell({ at }: { at: Date | null }) {
  const t = useTranslations('people.all');
  return at ? t('date', { at }) : <span className="text-text-2">{t('noLatest')}</span>;
}
