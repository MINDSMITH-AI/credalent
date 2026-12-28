'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function PrivacyError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.privacy');
  return <RouteError title={t('title')} message={t('error')} retry={retry} />;
});
