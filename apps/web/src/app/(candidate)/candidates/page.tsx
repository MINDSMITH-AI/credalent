import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import type { Metadata } from 'next';
import { newJobs } from '@/features/candidate-home/domain/new-jobs.ts';
import { candidateSite } from '@/server/flags';
import { toJobCards } from '@/server/jobCards';
import { getCatalogue } from '@/server/jobs';
import { getPublicJobs } from '@/server/publicJobs';
import { HomeView } from './HomeView.tsx';
// The website's hero motion (mk-rise), shared with the CHome hero; a feature's components/ holds .tsx only.
import '../../(marketing)/marketing.css';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { description: t('candidate.home.lead'), alternates: { canonical: '/candidates' } };
}

// Public: the candidate home page (AIV-P3-003), server-rendered. If the jobs cannot be read the rest still renders and
// "New this week" says so; the log carries a code only.
export default async function CandidateHome() {
  candidateSite();
  const read = await Promise.all([getPublicJobs().listPublicJobs(), getCatalogue().getPublishedCatalogue()]).catch(
    (error: unknown) => {
      log.error(
        {
          area: 'candidate-home',
          code: 'public_jobs_unavailable',
          'error.type': error instanceof Error ? error.name : 'unknown',
        },
        'public jobs read failed',
      );
      return null;
    },
  );
  return <HomeView newJobs={read && (await toJobCards(newJobs(read[0]), read[1]))} />;
}
