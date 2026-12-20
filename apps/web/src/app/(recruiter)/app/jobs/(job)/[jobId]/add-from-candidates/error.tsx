'use client';

import { MatchList } from '@/features/ranking/components/MatchList.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function AddFromCandidatesError({ retry }: { error: unknown; retry: () => void }) {
    return <MatchList state={{ status: 'error', onRetry: retry }} />;
  },
);
