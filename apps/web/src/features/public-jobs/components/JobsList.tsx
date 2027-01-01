import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card, FilterTabs, PageHeader, Pager } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { jobsHref, type City, type Family, type JobCardData, type Option } from '../domain/jobs-list.ts';
import { JobSearch } from './JobSearch.tsx';

import { JobBanner } from './JobBanner.tsx';

import { JobBrowser, type BrowseProps } from './JobBrowser.tsx';

// CJobs554 deviations: retain the public shell, token-based artwork and keyboard filter tabs.
// Keep title links for direct navigation and mobile, with a separate desktop preview.
// Bookmarks last for the tab (the artboard's "this session"), without account storage. Server paging stays newest first because
// sorting one page would misrepresent the results and pay bands can use different currencies.
// The saved count covers every saved job, not only those matching the search and filters (the artboard counts matches),
// and there is an "Other" function tab for job families the artboard does not name, so the tabs add up to "All".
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
  const empty = (
    <Card contentClassName="flex flex-col items-center gap-4 text-center">
      <p className="text-text-2">{t(noneOpen ? 'candidate.jobs.noneOpen' : 'candidate.jobs.empty')}</p>
      {/* No alert is stored (no new personal data): an account is the way to be ready when a job opens. */}
      <Link href={noneOpen ? '/candidates/signup' : jobsHref({})} className={buttonClassName('secondary')}>
        {t(noneOpen ? 'candidate.jobs.noneOpenAction' : 'candidate.jobs.clearFilters')}
      </Link>
    </Card>
  );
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
      {/* With a job saved, "Saved here" stays in reach even when the search or filter finds nothing. */}
      {jobs.length === 0 && browse.saved.length === 0 ? (
        empty
      ) : (
        <JobBrowser {...browse} pending={pending} empty={empty} />
      )}
      {/* "Saved here" is not paged. */}
      {!browse.onlySaved && (
        <Pager
          page={page - 1}
          pages={pageCount}
          hrefFor={(to) => jobsHref({ q, family, city, page: to + 1 })}
          renderLink={(href, props) => <Link href={href as Route} {...props} />}
          label={t('pager.label')}
          previousLabel={t('pager.previous')}
          nextLabel={t('pager.next')}
          status={t('pager.status', { page, pages: pageCount })}
        />
      )}
    </>
  );
}
