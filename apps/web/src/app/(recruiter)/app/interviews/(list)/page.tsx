import { featureState } from '@/server/features';
import { inActiveWorkspace } from '@/server/workspace';
import { notFound } from 'next/navigation';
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
  const data = await loadInterviews();
  if (!data) notFound();
  // AIV-P5-070: after `loadInterviews` authorised the page. The list stays; only the calendar view is locked.
  const locked = !!(await inActiveWorkspace((ctx) => featureState(ctx, 'interviews.calendar')))?.value.lock;
  return (
    <InterviewsClient {...data} withCalendar calendarLocked={locked} jobGone={(await searchParams).gone === 'job'} />
  );
}
