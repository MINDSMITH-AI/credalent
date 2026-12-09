'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// The candidate portal's token links (AIV-P1-347): a plain error page whose way on is Credalent's home.
export default function PortalErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'portal');
  return <RootError surface="portal" digest={digest} onRetry={retry} />;
}
