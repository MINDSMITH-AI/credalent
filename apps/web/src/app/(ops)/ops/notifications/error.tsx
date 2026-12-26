'use client';

import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data.
export default withReportedError('ops', function NotificationsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.messages');
  return <RouteError title={t('title')} retry={retry} />;
});
