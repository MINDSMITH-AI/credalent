import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { loadBranding } from '@/features/branding';
import { loadPortalPreview } from '@/features/evidence-portal/services/loadPortal.ts';
import { orNoAccess } from '@/features/status-page/components/InAppNotFound.tsx';
import { Portal } from '@/app/(portal)/r/[token]/Portal.tsx';

const previewOnce = cache(loadPortalPreview);
// A 404 or a refusal is decided here too, from the page's cached read, as in jobPageMetadata.
export const generateMetadata = ({ params }: PageProps<'/app/jobs/[jobId]/requests/[requestId]/preview'>) =>
  orNoAccess(async () => {
    const { jobId, requestId } = await params;
    if ((await previewOnce(jobId, requestId)) === 'notFound') notFound();
    return { title: (await getTranslations(defaultLocale, defaultTimeZone))('portal.pageTitle') };
  });

// "See what Sara will see" (AIV-P1-038): the upload page as the candidate will see it, in preview mode with nothing to
// submit. The control is the evidence module's `getRequest` (admins and recruiters; anyone else gets the 403 page), and
// a request of another job or workspace is not found; the job layout also refuses a member the job is not granted to.
export default async function PortalPreviewPage({
  params,
}: PageProps<'/app/jobs/[jobId]/requests/[requestId]/preview'>) {
  const { jobId, requestId } = await params;
  const page = await previewOnce(jobId, requestId);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!page) return null;
  if (page === 'notFound') notFound();
  // The workspace's header, as the candidate's link draws it (AIV-P2-079).
  return <Portal token={null} page={page} branding={await loadBranding()} />;
}
