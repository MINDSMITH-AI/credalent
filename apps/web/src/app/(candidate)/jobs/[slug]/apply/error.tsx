'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { JobDetailFailed } from '@/features/public-jobs/components/JobDetail.tsx';

// The job could not be read (AIV-P3-008 X4); the reason is in the server log.
export default withReportedError('candidate', function ApplyError({ retry }: { error: unknown; retry: () => void }) {
  return <JobDetailFailed onRetry={() => retry()} />;
});
