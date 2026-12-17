import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import type { Metadata } from 'next';
import { candidateSite } from '@/server/flags';
import { getPublicJobs } from '@/server/publicJobs';
import { CvCheckView } from './CvCheckView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('cvCheck.title'), description: t('cvCheck.intro') };
}

// The readability check needs no job, so a failed list leaves it working.
const openJobs = () =>
  getPublicJobs()
    .listPublicJobs()
    .catch((error: unknown) => {
      log.warn(
        { area: 'cv-check', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'cv check: no jobs',
      );
      return [];
    });

// Public: no account and no session (AIV-P3-010). `?job=<slug>` preselects the job a job page linked from (AIV-P3-011).
export default async function CvCheckPage({ searchParams }: PageProps<'/candidates/cv-check'>) {
  candidateSite();
  const [{ job: wanted }, jobs] = await Promise.all([searchParams, openJobs()]);
  const chosen = jobs.find(({ slug }) => slug === wanted) ?? jobs[0];
  return <CvCheckView jobs={jobs.map(({ slug, title }) => ({ slug, title }))} job={chosen?.slug ?? null} />;
}
