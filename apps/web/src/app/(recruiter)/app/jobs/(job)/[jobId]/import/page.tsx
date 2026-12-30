import { forbidden } from 'next/navigation';
import { applicationLinks } from '@/features/application-links/domain/applicationLinks.ts';
import { loadSourceCounts } from '@/features/application-links/server.ts';
import { loadChannels } from '@/features/channels/services/loadChannels.ts';
import { loadAddCvs } from '@/features/import/services/loadAddCvs.ts';
import { loadJobOutlook } from '@/features/outlook/services/loadJobOutlook.ts';
import { env } from '@/server/env';
import { pilotMode } from '@/server/flags';
import { loadJob } from '../loadJob.ts';
import { jobPageMetadata } from '../metadata.ts';
import { ImportClient } from './ImportClient.tsx';

export const generateMetadata = jobPageMetadata('import');

// Add CVs in Simple mode (AIV-P1-267, board S.2), the job's stage once called Bring in candidates (AIV-P1-101). The job
// comes from the layout's own read (loadJob, through the member's job scope), so another workspace's job is the
// layout's 404 and an ungranted one its 403. Admins and recruiters add CVs; a granted hiring owner or interviewer gets
// the 403 page, and the add-applicants action refuses them anyway.
export default async function ImportPage({ params }: PageProps<'/app/jobs/[jobId]/import'>) {
  const loaded = await loadJob((await params).jobId);
  // No workspace, or not found or forbidden: the layout renders that instead.
  if (!loaded || 'missing' in loaded) return null;
  if (!loaded.canImport) forbidden();
  // A closed job takes no CVs (AIV-P1-478): the header's banner says so and offers "Reopen job"; the upload refuses too.
  if (loaded.header.job.stage === 'closed') return null;
  const view = await loadAddCvs(loaded.header.job.id);
  if (!view) return null;
  const channels = await loadChannels(loaded.header.job.id);
  if (!channels) return null;
  const { header } = loaded;
  // The job's own links, from creation; never while pilot mode closes the candidate site (AIV-P2-094).
  const links = pilotMode() ? null : applicationLinks(env().AUTH_URL, header.job.publicSlug);
  return (
    <ImportClient
      view={view}
      channels={channels}
      jobId={header.job.id}
      jobTitle={header.job.title}
      links={links}
      counts={await loadSourceCounts(header.job.id)}
      outlook={await loadJobOutlook(header.job.id)}
    />
  );
}
