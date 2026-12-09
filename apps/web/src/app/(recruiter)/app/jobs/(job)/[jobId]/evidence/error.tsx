'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { EvidenceMatrix } from '@/features/job-evidence/components/EvidenceMatrix.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function EvidenceError({ retry }: { error: unknown; retry: () => void }) {
  return <EvidenceMatrix view={{ status: 'error', onRetry: retry }} />;
});
