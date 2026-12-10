import { notFound } from 'next/navigation';
import { loadCalibrate } from '@/features/calibrate/services/loadCalibrate.ts';
import { canDraftCalibration } from '@/server/assessment';
import { jobPageMetadata } from '../metadata.ts';
import { CalibrateClient } from './CalibrateClient.tsx';

export const generateMetadata = jobPageMetadata('calibrate');

// The Calibrate stage (AIV-P2-071), optional and never a gate. Assessment refuses interviewers and an ungranted job
// itself (the 403 page), not only the layout.
export default async function CalibratePage({ params }: PageProps<'/app/jobs/[jobId]/calibrate'>) {
  const data = await loadCalibrate((await params).jobId);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!data) return null;
  if (data === 'notFound') notFound();
  return <CalibrateClient data={data} canDraft={canDraftCalibration()} />;
}
