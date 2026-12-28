'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { InterviewsList } from '@/features/interviews/components/InterviewsList.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function JobInterviewsError({ retry }: { error: unknown; retry: () => void }) {
    return <InterviewsList view={{ status: 'error', onRetry: retry }} />;
  },
);
