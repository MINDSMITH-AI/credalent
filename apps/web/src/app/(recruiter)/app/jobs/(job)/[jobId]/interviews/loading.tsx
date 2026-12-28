import { InterviewsList } from '@/features/interviews/components/InterviewsList.tsx';

/** The job header stays; only its Interviews tab waits (AIV-P1-712). */
export default function JobInterviewsLoading() {
  return <InterviewsList view={{ status: 'loading' }} />;
}
