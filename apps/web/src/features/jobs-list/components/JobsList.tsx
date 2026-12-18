'use client';
// Pilot-Jobs artboard (docs/01-design/artboards/Pilot-Jobs.dc.html), AIV-P1-670; the card's own deviations are at the top of
// JobCard.tsx. Deviations:
// - The pilot shell (nav, top search, "Ask Credalent") is not ported, and so are the assistant strip, the client filter, the
//   header line of counts and the stage and hiring-owner columns of the earlier list: the ticket drops them.
// - The artboard's tabs are links to anchors; here they are the shared FilterTabs, kept in the URL as `?filter=`
//   (active, drafts, closed) so reload and Back keep the tab.
// - Each tab has a plain empty state, and a failed load a plain error with "Try again" (AIV-P1-670).
// - Copy follows the plain-words pass (AIV-P1-165 §15: "scoring guide"), not the artboard's "rubric".
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Empty, FilterTabs, Note, Tile, Toolbar } from '@credalent/ui';
import { Briefcase } from 'lucide-react';
import type { ReactNode } from 'react';
import { JOB_FILTERS, parseFilter, type JobFilter, type JobRow } from '../domain/jobsList.ts';
import { JobCard } from './JobCard.tsx';

export type JobsListView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      rows: JobRow[];
      filter: JobFilter;
      counts: Record<JobFilter, number>;
      onFilterChange: (filter: JobFilter) => void;
    };

/** Every job as a card in three tabs: where it stands and the one thing to do next (AIV-P1-670). */
export function JobsList({
  view,
  canImport = false,
  header,
}: {
  view: JobsListView;
  canImport?: boolean;
  /** The page's heading; the loading and error states draw their own. */
  header?: ReactNode;
}) {
  const t = useTranslations('jobsList');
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
      <div role="alert" className="flex flex-col items-start gap-3">
        <Note tone="err" lead={t('errorLead')}>
          {t('error')}
        </Note>
        <Button onClick={view.onRetry}>{t('retry')}</Button>
      </div>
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
          >
            {t(`empty.${view.filter}`)}
          </Empty>
        </Card>
      ) : (
        <ul aria-label={t('caption')} className="grid grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] gap-4">
          {view.rows.map((row) => (
            <li key={row.id} className="*:min-w-0">
              <JobCard row={row} canImport={canImport} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
