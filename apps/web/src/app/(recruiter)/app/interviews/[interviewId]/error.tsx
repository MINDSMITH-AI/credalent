'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { ScorecardState } from '@/features/scorecard/components/ScorecardState.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function ScorecardError({ retry }: { error: unknown; retry: () => void }) {
    return <ScorecardState view={{ status: 'error', onRetry: retry }} />;
  },
);
