'use client';
// Pilot-Jobs artboard (docs/01-design/artboards/Pilot-Jobs.dc.html), AIV-P1-670; the card's own deviations are at the top of
// JobCard.tsx. Deviations:
// - The pilot shell (nav, top search, "Ask Credalent") is not ported, and so are the assistant strip, the client filter, the
//   header line of counts and the stage and hiring-owner columns of the earlier list: the ticket drops them.
// - The artboard's tabs are links to anchors; here they are the shared FilterTabs, kept in the URL as `?filter=`
//   (active, drafts, closed) so reload and Back keep the tab.
// - Each tab has a plain empty state, and a failed load a plain error with "Try again" (AIV-P1-670).
// - Copy follows the plain-words pass (AIV-P1-165 §15: "scoring guide"), not the artboard's "rubric".
// - "Add a job" is in the page's bottom bar, not in the header (DESIGN.md "List pages", AIV-P1-765).
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card, Empty, FilterTabs, Pager, Tile, Toolbar } from '@credalent/ui';
import { Briefcase, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { JOB_FILTERS, JOBS_PAGE, parseFilter, type JobFilter, type JobRow } from '../domain/jobsList.ts';
import { JobCard } from './JobCard.tsx';

export type JobsListView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      rows: JobRow[];
      filter: JobFilter;
      counts: Record<JobFilter, number>;
      /** The page of the tab's jobs shown (10 a page), from 0. */
      total: number;
      page: number;
      pages: number;
      onPage: (page: number) => void;
      onFilterChange: (filter: JobFilter) => void;
    };

/** Every job as a card in three tabs: where it stands and the one thing to do next (AIV-P1-670). */
export function JobsList({
  view,
  canImport = false,
  header,
}: {
  view: JobsListView;
  /** Admins and recruiters add jobs and CVs: the empty list of open jobs then offers "Add a job" (AIV-P1-786). */
  canImport?: boolean;
  /** The page's heading; the loading and error states draw their own. */
  header?: ReactNode;
}) {
  const t = useTranslations('jobsList');
  const tp = useTranslations('pager');
  const te = useTranslations('errors');
  if (view.status === 'loading')
    return (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] gap-4">
        {[0, 1, 2].map((i) => (
          <Card key={i} loading {...(i === 0 && { loadingLabel: t('loading') })}>
            {null}
          </Card>
        ))}
      </div>
    );
  if (view.status === 'error')
    return (
      <Card flush>
        <Empty
          level={2}
          title={te('title')}
          error={{
            icon: <TriangleAlert aria-hidden="true" className="size-5" />,
            retryLabel: te('retry'),
            onRetry: view.onRetry,
            lost: te('nothingLost'),
          }}
        />
      </Card>
    );
  return (
    <div className="flex flex-col gap-6">
      {header}
      <Toolbar
        label={t('filterLabel')}
        start={
          <FilterTabs
            bare
            label={t('filterLabel')}
            tabs={JOB_FILTERS.map((filter) => ({
              value: filter,
              label: t(`filters.${filter}`),
              count: view.counts[filter],
            }))}
            value={view.filter}
            onValueChange={(value) => view.onFilterChange(parseFilter(value))}
          />
        }
      />
      {view.rows.length === 0 ? (
        <Card>
          <Empty
            level={2}
            tile={
              <Tile>
                <Briefcase aria-hidden="true" className="size-4.5" />
              </Tile>
            }
            title={t(`emptyTitle.${view.filter}`)}
            action={
              view.filter === 'active' &&
              canImport && (
                <Link href="/app/jobs/new" className={buttonClassName('secondary')}>
                  {t('addEmpty')}
                </Link>
              )
            }
          >
            {t(`empty.${view.filter}`)}
          </Empty>
        </Card>
      ) : (
        <>
          {/* Each card spans six rows of this grid (its subgrid), so cards side by side share title, tags, figures and footer rows. */}
          <ul aria-label={t('caption')} className="grid grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] gap-4">
            {view.rows.map((row) => (
              <li key={row.id} className="row-span-6 grid grid-rows-subgrid *:min-w-0">
                <JobCard row={row} canImport={canImport} />
              </li>
            ))}
          </ul>
          {view.pages > 1 && (
            <Pager
              page={view.page}
              pages={view.pages}
              onPage={view.onPage}
              summary={tp('summary', {
                from: view.page * JOBS_PAGE + 1,
                to: Math.min(view.total, (view.page + 1) * JOBS_PAGE),
                total: view.total,
              })}
              label={t('pages')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: view.page + 1, pages: view.pages })}
            />
          )}
        </>
      )}
    </div>
  );
}
