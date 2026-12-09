'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { Scorecard } from '@/features/scorecard/components/Scorecard.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function ScorecardError({ retry }: { error: unknown; retry: () => void }) {
    return <Scorecard view={{ status: 'error', onRetry: retry }} />;
  },
);
