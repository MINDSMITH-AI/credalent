'use client';
// Deviations from the R-Jobs artboard (AIV-P1-507; the card's own are at the top of JobCard.tsx):
// - Active is the open jobs with an approved scoring guide, Drafts the open jobs without one, Closed the closed ones
//   (AIV-P1-206); the old "Needs your action" filter is the pace chip on each card.
// - An agency's client filter (AIV-P1-056) and the card stack below 640 px are kept; the artboard draws neither.
// - Active, Drafts and Closed is a segmented control in the page heading beside "Add a job", not tabs under it, and the
//   two definition links of AIV-P1-383 are gone (owner, 13 Dec 2026, AIV-P1-525).
// - The assistant strip names what an agent can do in plain words, not the artboard's tool ids (owner, 13 Dec 2026).
// - The assistant strip is drawn for members who may ask (admins and recruiters); its question opens the Ask Credalent
//   drawer.
// - Copy follows the plain-words pass (AIV-P1-165 §15: "scoring guide", "evidence"), not the artboard's "rubric".
import { useTranslations } from '@credalent/i18n/react';
import {
  Agent,
  Button,
  Card,
  Empty,
  Label,
  Note,
  SegmentedControl,
  Select,
  Tile,
  buttonClassName,
} from '@credalent/ui';
import { Briefcase, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { JOB_FILTERS, parseFilter, type ClientOption, type JobFilter, type JobRow } from '../domain/jobsList.ts';
import { JobCard } from './JobCard.tsx';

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
      /** An agency's clients for the client filter; null for an in-house team (AIV-P1-056). */
      clients: ClientOption[] | null;
      /** The chosen client's id; '' is every job. */
      client: string;
      onClientChange: (client: string) => void;
      /** Opens Ask Credalent with a question; null for members who may not ask, who get no assistant strip. */
      onAsk: ((question: string) => void) | null;
    };

/** Active, Drafts and Closed with their counts; the page draws them in its heading, beside "Add a job". */
export function JobsTabs({ view }: { view: JobsListView }) {
  const t = useTranslations('jobsList');
  if (view.status !== 'ready' || view.total === 0) return null;
  return (
    <SegmentedControl
      legend={<span className="sr-only">{t('filterLabel')}</span>}
      options={JOB_FILTERS.map((filter) => ({
        value: filter,
        label: (
          <>
            {t(`filters.${filter}`)} <span className="tabular-nums">{view.counts[filter]}</span>
          </>
        ),
      }))}
      value={view.filter}
      onValueChange={(value) => view.onFilterChange(parseFilter(value))}
    />
  );
}

/** Every job as a card, where it stands and what it needs (AIV-P1-006). Every figure shows its basis (AGENTS.md 1.7). */
export function JobsList({
  view,
  canImport = false,
  header,
}: {
  view: JobsListView;
  canImport?: boolean;
  /** The page's heading, which holds `JobsTabs`; without one the tabs lead the list. */
  header?: ReactNode;
}) {
  const t = useTranslations('jobsList');
  const titles = useTranslations('mcp.titles');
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
  const add = canImport && (
    // The header holds the page's one primary; the empty state's is its second way in.
    <Link href="/app/jobs/new" className={buttonClassName('secondary')}>
      <Plus aria-hidden="true" className="size-4" />
      {t('add')}
    </Link>
  );
  return (
    <div className="flex flex-col gap-4">
      {header ?? <JobsTabs view={view} />}
      {view.onAsk && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[{ id: 'furthest', label: t('agent.furthest') }]}
          onSelect={() => view.onAsk?.(t('agent.furthest'))}
          actions={[titles('list_jobs'), titles('create_job_draft')]}
        />
      )}
      {view.clients && view.clients.length > 0 && (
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
      {view.rows.length === 0 ? (
        <Card>
          <Empty
            level={2}
            tile={
              <Tile>
                <Briefcase aria-hidden="true" className="size-4.5" />
              </Tile>
            }
            title={view.total > 0 ? t('emptyFilteredTitle') : t('emptyTitle')}
            action={view.total === 0 ? add : undefined}
          >
            {view.total > 0 ? t('emptyFiltered') : t('empty')}
          </Empty>
        </Card>
      ) : (
        <ul aria-label={t('caption')} className="grid grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] gap-4">
          {view.rows.map((row) => (
            <li key={row.id} className="row-span-6 grid grid-rows-subgrid *:min-w-0">
              <JobCard row={row} canImport={canImport} agency={view.clients !== null} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
