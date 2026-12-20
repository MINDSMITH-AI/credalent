import { notFound } from 'next/navigation';
import { loadMatches } from '@/features/ranking/services/loadMatches.ts';
import { jobPageMetadata } from '../metadata.ts';
import { Matches } from './Matches.tsx';

export const generateMetadata = jobPageMetadata('addFromCandidates');

// "Add from your candidates" (AIV-P2-153). Loading and error states: loading.tsx and error.tsx beside this page. The
// match read refuses a job-scoped role itself (the 403 page), not only the layout.
export default async function AddFromCandidatesPage({ params }: PageProps<'/app/jobs/[jobId]/add-from-candidates'>) {
  const data = await loadMatches((await params).jobId);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!data) return null;
  if (data === 'notFound') notFound();
  return <Matches data={data} />;
}
