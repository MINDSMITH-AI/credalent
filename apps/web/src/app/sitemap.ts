import { indexableJobs } from '@credalent/jobs';
import type { MetadataRoute } from 'next';
import { pilotMode } from '@/server/flags';
import { getPublicJobs } from '@/server/publicJobs';
import { siteOrigin } from '@/server/seo';

// Read per request, so a job that is unpublished, closed or flagged drops out at once, not at the next build.
export const dynamic = 'force-dynamic';

// The website, the jobs list and each job open for applications (AIV-P5-005). While the pilot runs the candidate site
// is closed, so no job page is listed. shortcut: /privacy, /terms and /contact are listed when their pages exist
// (AIV-P1-241).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  const pilot = pilotMode();
  const jobs = indexableJobs(pilot ? [] : await getPublicJobs().listPublicJobs(), pilot);
  return [
    { url: origin },
    ...(pilot ? [] : [{ url: `${origin}/jobs` }]),
    ...jobs.map((job) => ({ url: `${origin}/jobs/${job.slug}`, lastModified: job.postedAt })),
  ];
}
