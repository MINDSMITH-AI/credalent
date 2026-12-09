'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { AddCvsFailed } from '@/features/import/components/AddCvs.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function ImportError({ retry }: { error: unknown; retry: () => void }) {
  return <AddCvsFailed onRetry={retry} />;
});
