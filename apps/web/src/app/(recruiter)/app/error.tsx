'use client';

import { RootError } from '@/features/status-page/components/RootError.tsx';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// The recruiter app's error page (AIV-P1-347), inside the shell; the way on is the desk.
export default function RecruiterErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'recruiter');
  return <RootError surface="recruiter" digest={digest} onRetry={retry} />;
}
