import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { jobPosting, jobTypeLabel, offeredToSearch, SLUG, type PublicJob } from '@credalent/jobs';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { postedDaysAgo } from '@/features/public-jobs/domain/jobs-list.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { payLine } from '@/server/jobCards';
import { getCatalogue } from '@/server/jobs';
import { getPublicJobs } from '@/server/publicJobs';
import { siteOrigin } from '@/server/seo';
import { JobDetailView } from './JobDetailView.tsx';

type Props = PageProps<'/jobs/[slug]'>;

// One read per request, shared by the title and the page. An open job, or one whose close day has passed (AIV-P3-017:
// it says when applications closed, with no Apply). A job taken down, one not open yet, or a slug no job had, renders
// not-found.tsx ("This job is no longer open") with a 404.
const openJob = cache(async (slug: string) => {
  // Slugs are at most 60 characters of title plus 13 of tail (slugFor); a longer one is no job, so skip the read.
  const found = slug.length <= 100 && SLUG.test(slug) ? await getPublicJobs().findPublicJob(slug) : null;
  return found?.job ? { job: found.job, closed: !found.open } : null;
});

// shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9); take it from the port when the web app has one.
const offered = (job: PublicJob, closed: boolean) => !closed && offeredToSearch(job, new Date());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  candidateSite();
  const slug = (await params).slug;
  const found = await openJob(slug);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  if (!found) return { title: t('candidate.job.notFoundTitle') };
  const { job, closed } = found;
  const description = t('candidate.job.metaDescription', { title: job.title });
  return {
    title: job.title,
    description,
    alternates: { canonical: `/jobs/${slug}` },
    openGraph: { title: job.title, description },
    twitter: { card: 'summary_large_image' },
    // A job closed to applications stays reachable but is no longer offered to search engines, nor is one that asks
    // applicants to pay (#530's rule) until a person decides.
    ...(!offered(job, closed) && { robots: { index: false } }),
  };
}

// Public: one job's needs, levels and how candidates are judged (AIV-P3-005), read as aivera_public. One template for
// every job type: the competencies and evidence wording come from the read model.
export default async function JobPage({ params }: Props) {
  candidateSite();
  const slug = (await params).slug;
  const found = await openJob(slug);
  if (!found) notFound();
  const { job, closed } = found;
  const [t, catalogue] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    getCatalogue().getPublishedCatalogue(),
  ]);
  const userId = await getCandidateSessionUserId();
  const profile = userId
    ? await getCandidateAccounts().withAccount(userId, async (ctx) => {
        const { headline, workType } = await getCandidateAccounts().getMyAccount(ctx);
        return headline?.trim() || (workType ? jobTypeLabel(catalogue, workType) : null);
      })
    : null;
  const pay = job.payBand ? await payLine(job.payBand) : t('candidate.job.payNotDisclosed');
  // JobPosting data only for a job open now that does not ask applicants to pay; `<` is escaped so no listing text can
  // end the script element.
  const posting = offered(job, closed) ? jobPosting(job, { origin: siteOrigin(), now: new Date() }) : null;
  return (
    <>
      {posting && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(posting).replaceAll('<', '\\u003c') }}
        />
      )}
      <JobDetailView
        title={job.title}
        descriptor={job.descriptor}
        location={job.location}
        jobTypeLabel={jobTypeLabel(catalogue, job.jobType)}
        pay={pay}
        // shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9); take it from the port when the web app
        // has one.
        postedDays={postedDaysAgo(job.postedAt, new Date())}
        slug={slug}
        key={slug}
        signedIn={userId !== null}
        profile={profile}
        description={job.description}
        contract={job.contract}
        workPattern={job.workPattern}
        competencies={job.competencies}
        applicationsCloseOn={job.applicationsCloseOn}
        closed={closed}
      />
    </>
  );
}
