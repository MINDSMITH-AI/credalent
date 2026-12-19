'use client';

import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// A job read that failed (the layout's or a page's). The error itself is not shown or logged here: its message may
// carry data; the server log has it by digest.
export default withReportedError('recruiter', function JobError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('jobHeader');
  return <RouteError title={t('job')} retry={retry} />;
});
