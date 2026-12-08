'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// The operator console's error page (AIV-P1-347); the way on is the overview.
export default function OpsErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'ops');
  return <RootError surface="ops" digest={digest} onRetry={retry} />;
}
