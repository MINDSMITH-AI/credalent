'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// The candidate site's error page (AIV-P1-347), inside its own header and footer; the way on is the jobs.
export default function CandidateErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'candidate');
  return <RootError surface="candidate" digest={digest} onRetry={retry} />;
}
