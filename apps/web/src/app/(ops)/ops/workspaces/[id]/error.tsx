'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function WorkspaceError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.workspaces');
  return (
    <>
      <PageHeader title={t('title')} />
      <Card>
        <p role="alert" className="mb-3 text-body text-text">
          {t('detail.error')}
        </p>
        <Button onClick={retry}>{t('retry')}</Button>
      </Card>
    </>
  );
});
