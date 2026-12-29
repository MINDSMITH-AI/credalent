'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function BusinessError({ retry }: { error: unknown; retry: () => void }) {
  // The section's layout keeps the heading and tabs above it.
  return <RouteError retry={retry} />;
});
