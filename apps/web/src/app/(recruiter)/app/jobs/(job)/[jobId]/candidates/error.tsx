'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { RankingTable } from '@/features/ranking/components/RankingTable.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'recruiter',
  function CandidatesError({ retry }: { error: unknown; retry: () => void }) {
    return <RankingTable view={{ status: 'error', onRetry: retry }} />;
  },
);
