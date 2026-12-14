import { notFound } from 'next/navigation';
import { loadPackOnce } from './loadPackOnce.ts';

// Decided here, above the page's loading boundary, so an unknown pack of an existing job is a real 404 response, not a
// streamed 200 (as the scorecard's layout does, AIV-P1-495). The page reads the same cached answer.
export default async function PackLayout({ children, params }: LayoutProps<'/app/jobs/[jobId]/packs/[packId]'>) {
  const { jobId, packId } = await params;
  if ((await loadPackOnce(jobId, packId)) === 'notFound') notFound();
  return children;
}
