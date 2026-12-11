'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { Button, PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function FeatureMasterError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.features');
  return (
    <>
      <PageHeader title={t('title')} />
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-body text-text">{t('error')}</p>
        <Button onClick={retry}>{t('retry')}</Button>
      </div>
    </>
  );
});
