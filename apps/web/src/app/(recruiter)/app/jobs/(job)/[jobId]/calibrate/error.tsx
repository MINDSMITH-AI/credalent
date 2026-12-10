'use client';

import { CalibrateError } from '@/features/calibrate/components/CalibrateStatus.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function CalibrateErrorPage({ retry }: { error: unknown; retry: () => void }) {
    return <CalibrateError onRetry={retry} />;
  },
);
