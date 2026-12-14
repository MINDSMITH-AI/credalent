'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { DecisionPack } from '@/features/decision-pack/components/DecisionPack.tsx';

// Beside the pack's layout, which reads the pack too: an error there is not the job-level error page (AIV-P1-495).
// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function PackError({ retry }: { error: unknown; retry: () => void }) {
  return <DecisionPack view={{ status: 'error', onRetry: retry }} />;
});
