'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';

// The whole page is replaced, so no partial total is shown; the error's message may carry data and is not shown.
export default withReportedError('ops', function TransactionsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.transactions');
  return <RouteError title={t('title')} retry={retry} />;
});
