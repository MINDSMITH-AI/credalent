'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// The site-wide fallback (AIV-P1-347). The error is never shown: its text may carry data. The reference is its digest,
// which the server log has; the browser reports only the digest and the surface (api/client-error).
// shortcut: wording is the same for every surface that has no error.tsx of its own (the marketing site, sign-in).
export default function RootErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'site');
  return <RootError surface="site" digest={digest} onRetry={retry} />;
}
