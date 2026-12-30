'use client';

import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// A tab that failed to load, under the company's heading. The error itself is not shown or logged here.
export default withReportedError('ops', function CompanyTabError({ retry }: { error: unknown; retry: () => void }) {
  return <RouteError retry={retry} />;
});
