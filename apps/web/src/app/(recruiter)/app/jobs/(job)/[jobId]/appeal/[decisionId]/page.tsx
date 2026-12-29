import { forbidden, notFound } from 'next/navigation';
import { loadAppeal } from '@/features/listing-appeal/services/loadAppeal.ts';
import { jobPageMetadata } from '../../metadata.ts';
import { AppealClient } from './AppealClient.tsx';

export const generateMetadata = jobPageMetadata('appeal');

// "Appeal this decision" from the moderation email (AIV-P5-062). The link is an address, not a pass: loadAppeal needs a
// member who may publish the job (403), and the job and the decision in the active workspace (404).
export default async function AppealDecisionPage({ params }: PageProps<'/app/jobs/[jobId]/appeal/[decisionId]'>) {
  const page = await loadAppeal(await params);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!page) return null;
  if (page === 'forbidden') forbidden();
  if (page === 'notFound') notFound();
  return <AppealClient page={page} />;
}
