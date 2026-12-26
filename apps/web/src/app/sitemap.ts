import { indexableJobs } from '@credalent/jobs';
import type { MetadataRoute } from 'next';
import { legalDocs } from '@/features/legal-pages/domain/documents.ts';
import { pilotMode } from '@/server/flags';
import { getPublicJobs } from '@/server/publicJobs';
import { siteOrigin } from '@/server/seo';

// Read per request, so a job that is unpublished, closed or flagged drops out at once, not at the next build.
export const dynamic = 'force-dynamic';

// Public: the website, the candidate home, the jobs list and each job open for applications (AIV-P5-005). While the
// pilot runs the candidate site is closed, so only the website and the notices are listed.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  const pilot = pilotMode();
  const jobs = indexableJobs(await getPublicJobs().listPublicJobs(), pilot);
  return [
    { url: origin },
    ...Object.keys(legalDocs).map((doc) => ({ url: `${origin}/${doc}` })),
    ...(pilot
      ? []
      : [
          { url: `${origin}/candidates` },
          { url: `${origin}/jobs` },
          { url: `${origin}/candidates/cv-check` },
          { url: `${origin}/candidates/plans` },
        ]),
    ...jobs.map((job) => ({ url: `${origin}/jobs/${job.slug}`, lastModified: job.postedAt })),
  ];
}
