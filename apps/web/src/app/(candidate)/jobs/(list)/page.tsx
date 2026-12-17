import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { jobsListView } from '@/features/public-jobs/domain/jobs-list.ts';
import { parseJobsQuery } from '@/features/public-jobs/domain/jobs-query.ts';
import { candidateSite } from '@/server/flags';
import { toJobCards } from '@/server/jobCards';
import { getCatalogue } from '@/server/jobs';
import { getPublicJobs } from '@/server/publicJobs';
import { PublicJobs } from './PublicJobs.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // One canonical for every search and filter of the list (AIV-P5-005).
  return {
    title: t('candidate.jobs.title'),
    description: t('candidate.jobs.intro'),
    alternates: { canonical: '/jobs' },
  };
}

// Public: the candidate site's jobs list (AIV-P3-004), read as aivera_public; a failed read renders error.tsx.
// shortcut: search, chips and paging run over every open job in memory; move them into SQL on jobs.public_job when
// the open jobs pass a few hundred.
export default async function JobsPage({ searchParams }: PageProps<'/jobs'>) {
  candidateSite();
  const query = parseJobsQuery(await searchParams);
  const [jobs, catalogue] = await Promise.all([
    getPublicJobs().listPublicJobs(),
    getCatalogue().getPublishedCatalogue(),
  ]);
  const view = jobsListView(jobs, query);
  const cards = await toJobCards(view.jobs, catalogue);
  return (
    <PublicJobs
      q={query.q}
      family={query.family}
      city={query.city}
      families={view.families}
      cities={view.cities}
      page={view.page}
      pageCount={view.pageCount}
      jobs={cards.map((card, i) => ({
        ...card,
        preview: { description: view.jobs[i]?.description ?? null, competencies: view.jobs[i]?.competencies ?? [] },
      }))}
    />
  );
}
