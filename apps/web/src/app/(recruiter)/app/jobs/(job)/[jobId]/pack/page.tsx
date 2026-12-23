import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { requireFeature } from '@/server/requireFeature';
import { notFound } from 'next/navigation';
import { loadBranding } from '@/features/branding';
import { loadSendShortlist } from '@/features/decision-pack/services/loadSendShortlist.ts';
import { jobPageMetadata } from '../metadata.ts';
import { SendShortlistClient } from './SendShortlistClient.tsx';

export const generateMetadata = jobPageMetadata('pack');

// The job's Decision tab, rebuilt as Simple mode's "Send the shortlist" (AIV-P1-268, board S.6): the three steps, the
// latest send and the earlier shortlists. Admins and recruiters on the job; anyone else gets the 403 page.
export default async function JobPackPage({ params }: PageProps<'/app/jobs/[jobId]/pack'>) {
  const { jobId } = await params;
  const [page, branding] = await Promise.all([loadSendShortlist(jobId), loadBranding()]);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!page || !branding) return null;
  if (page === 'notFound') notFound();
  // AIV-P5-043: after the loader above authorised the page.
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const locked = await requireFeature('packs.client', { href: '/app/packs', label: t('featureLock.packsBack') });
  if (locked) return locked;
  return <SendShortlistClient page={page} branding={branding} />;
}
