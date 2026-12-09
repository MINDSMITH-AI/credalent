'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { AuditLog } from '@/features/ops/components/AuditLog.tsx';
import { PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function AuditError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.audit');
  return (
    <>
      <PageHeader title={t('title')} />
      <AuditLog table={{ status: 'error', onRetry: retry }} />
    </>
  );
});
