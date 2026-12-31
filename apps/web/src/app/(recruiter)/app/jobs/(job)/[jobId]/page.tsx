import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { jobHref } from '@/features/jobs-list/domain/jobsList.ts';
import { loadJob } from './loadJob.ts';
import { jobPageMetadata } from './metadata.ts';

// Only an unknown job shows a title here: any other goes on to its page.
export const generateMetadata = jobPageMetadata('rubric');

// A job opens where the Jobs list opens it (AIV-P1-782): its ranking once the scoring guide is approved, else the guide.
export default async function JobPage({ params }: PageProps<'/app/jobs/[jobId]'>) {
  const { jobId } = await params;
  const job = await loadJob(jobId);
  // No workspace, or a job the member cannot open: the layout answers for both.
  if (!job || 'missing' in job) return null;
  redirect(jobHref({ id: jobId, rubric: { approved: job.header.approved !== null, latest: null } }) as Route);
}
