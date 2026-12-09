'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { UploadLinkFailed } from '@/features/import/components/UploadLink.tsx';
import { PageHeader } from '@credalent/ui';

// The CV upload link could not be read (AIV-P1-231); the server log has the error by digest.
export default withReportedError('recruiter', function UploadError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('uploadLink');
  return (
    <>
      <PageHeader title={t('metaTitle')} />
      <UploadLinkFailed onRetry={retry} />
    </>
  );
});
