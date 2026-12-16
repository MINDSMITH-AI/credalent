import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, FilterTabs, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { jobsHref, type City, type Family, type JobCardData, type Option } from '../domain/jobs-list.ts';
import { JobSearch } from './JobSearch.tsx';

import { JobBanner } from './JobBanner.tsx';

import { JobBrowser, type BrowseProps } from './JobBrowser.tsx';

// CJobs554 deviations: retain the public shell, token-based artwork and keyboard filter tabs.
// Keep title links for direct navigation and mobile, with a separate desktop preview.
// Bookmarks stay on this page without account storage. Server paging stays newest first because
// sorting one page would misrepresent the results and pay bands can use different currencies.
export type JobsListProps = {
  q: string;
  family: Family | 'all';
  city: City | 'all';
  families: Option<Family>[];
  cities: Option<City>[];
  jobs: JobCardData[];
  page: number;
  pageCount: number;
  /** True while a chosen option waits for the server's list. */
  pending?: boolean;
  onFilterChange: (key: 'family' | 'city', value: string) => void;
};

const link = 'font-bold text-text underline-offset-4 hover:underline';

export function JobsList({
  q,
  family,
  city,
  families,
  cities,
  jobs,
  page,
  pageCount,
  browse,
  pending = false,
  onFilterChange,
}: JobsListProps & { browse: BrowseProps }) {
  const t = useTranslations();
  const noneOpen = jobs.length === 0 && !q && family === 'all' && city === 'all';
  const tabs = (options: Option<Family | City>[]) =>
    options.map(({ value, count }) => ({ value, count, label: t(`candidate.jobs.filters.${value}`) }));
  return (
    <>
      <JobBanner>
        <PageHeader title={t('candidate.jobs.title')} description={t('candidate.jobs.intro')} />
        {!noneOpen && <JobSearch q={q} family={family} city={city} className="block" />}
      </JobBanner>
      {!noneOpen && (families.length > 1 || cities.length > 1) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {families.length > 1 && (
            <FilterTabs
              label={t('candidate.jobs.familyLabel')}
              value={family}
              onValueChange={(value) => onFilterChange('family', value)}
              tabs={tabs(families)}
            />
          )}
          {cities.length > 1 && (
            <FilterTabs
              label={t('candidate.jobs.cityLabel')}
              value={city}
              onValueChange={(value) => onFilterChange('city', value)}
              tabs={tabs(cities)}
            />
          )}
        </div>
      )}
      {jobs.length === 0 ? (
        <Card contentClassName="flex flex-col items-center gap-4 text-center">
          <p className="text-text-2">{t(noneOpen ? 'candidate.jobs.noneOpen' : 'candidate.jobs.empty')}</p>
          {/* No alert is stored (no new personal data): an account is the way to be ready when a job opens. */}
          <Link href={noneOpen ? '/candidates/signup' : jobsHref({})} className={buttonClassName('secondary')}>
            {t(noneOpen ? 'candidate.jobs.noneOpenAction' : 'candidate.jobs.clearFilters')}
          </Link>
        </Card>
      ) : (
        <JobBrowser {...browse} pending={pending} />
      )}
      {pageCount > 1 && (
        <nav aria-label={t('candidate.jobs.pages')} className="flex flex-wrap items-center gap-4">
          {page > 1 && (
            <Link href={jobsHref({ q, family, city, page: page - 1 })} className={link}>
              {t('candidate.jobs.previous')}
            </Link>
          )}
          <span className="text-meta text-text-2">{t('candidate.jobs.pageOf', { page, pageCount })}</span>
          {page < pageCount && (
            <Link href={jobsHref({ q, family, city, page: page + 1 })} className={link}>
              {t('candidate.jobs.next')}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

/** The list while the server reads the jobs (loading.tsx). */
export function JobsListLoading() {
  const t = useTranslations('candidate.jobs');
  return (
    <>
      <PageHeader title={t('title')} description={t('intro')} />
      <Card loading loadingLabel={t('loading')} />
    </>
  );
}

/** The jobs could not be read (error.tsx): the frame stays, with a way to try again. */
export function JobsListFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('candidate.jobs');
  return (
    <div className="flex flex-col items-start gap-3">
      <PageHeader title={t('title')} />
      <p role="alert" className="text-text-2">
        {t('failed')}
      </p>
      <Button onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}
