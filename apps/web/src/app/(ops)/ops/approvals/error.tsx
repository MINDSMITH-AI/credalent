'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { ApprovalsList } from '@/features/ops/components/ApprovalsList.tsx';
import { PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function ApprovalsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.approvals');
  return (
    <>
      <PageHeader title={t('title')} />
      <ApprovalsList rows={[]} failed={{ onRetry: retry }} />
    </>
  );
});
