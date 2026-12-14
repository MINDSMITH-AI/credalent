'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { Button, PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function SettingsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('settings');
  return (
    <>
      <PageHeader title={t('title')} />
      <p role="alert" className="text-body text-text">
        {t('error')}
      </p>
      <Button onClick={retry} className="self-start">
        {t('retry')}
      </Button>
    </>
  );
});
