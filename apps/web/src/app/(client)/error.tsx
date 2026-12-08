'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// A client link's error page (AIV-P1-347): the holder has no home to go to, so the page says whom to ask.
export default function ClientErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'client');
  return <RootError surface="client" digest={digest} onRetry={retry} />;
}
