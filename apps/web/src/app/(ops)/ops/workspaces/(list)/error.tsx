'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { WorkspacesList } from '@/features/ops/components/WorkspacesList.tsx';
import { PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function WorkspacesError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.workspaces');
  return (
    <>
      <PageHeader title={t('title')} />
      <WorkspacesList table={{ status: 'error', onRetry: retry }} />
    </>
  );
});
