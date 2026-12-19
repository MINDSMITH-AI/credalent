'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { JobsListFailed } from '@/features/public-jobs/components/JobsListStates.tsx';

// The jobs list could not be read (AIV-P3-004 X4); the reason is in the server log.
export default withReportedError('candidate', function JobsError({ retry }: { error: unknown; retry: () => void }) {
  return <JobsListFailed onRetry={() => retry()} />;
});
