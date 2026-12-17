import { redirect } from 'next/navigation';
import { jobPageMetadata } from './metadata.ts';

// Only an unknown job shows a title here: any other goes on to its rubric.
export const generateMetadata = jobPageMetadata('rubric');

// A job opens on its rubric; the Jobs list links straight to the rubric or the ranking.
export default async function JobPage({ params }: PageProps<'/app/jobs/[jobId]'>) {
  redirect(`/app/jobs/${(await params).jobId}/rubric`);
}
