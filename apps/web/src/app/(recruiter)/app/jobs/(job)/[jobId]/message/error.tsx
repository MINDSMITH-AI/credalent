'use client';

import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function MessageError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('messageCandidates');
  return <RouteError step title={t('title')} retry={retry} />;
});
