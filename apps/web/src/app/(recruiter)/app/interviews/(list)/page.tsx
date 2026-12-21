import { notFound } from 'next/navigation';
import { parseJobFilter } from '@/features/interviews/domain/interviews.ts';
import { loadInterviews } from '@/features/interviews/services/loadInterviews.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../../Placeholder.tsx';
import { InterviewsClient } from './InterviewsClient.tsx';

export const generateMetadata = screenMetadata('interviews');

// The Interviews page (AIV-P2-002), a calendar with the list as one of its views (AIV-P1-311). Loading and error states: loading.tsx and error.tsx beside this page, inside the
// (list) group so an interview's scorecard page (../[interviewId], AIV-P2-004) keeps its own. Every role opens it; the interviews contract
// returns only the jobs the member is granted and, to an interviewer, their own interviews.
export default async function InterviewsPage({ searchParams }: PageProps<'/app/interviews'>) {
  await requireScreen('interviews');
  // `?job=` (a link from a job's page) narrows the page to that job when the member may see it.
  const data = await loadInterviews(undefined, new Date(), parseJobFilter((await searchParams).job));
  if (!data) notFound();
  return <InterviewsClient {...data} withCalendar />;
}
