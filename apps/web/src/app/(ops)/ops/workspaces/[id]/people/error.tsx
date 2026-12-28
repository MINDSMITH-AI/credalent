'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';
import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('ops', function CompanyPeopleError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('ops.companyPeople');
  return (
    <>
      <PageHeader title={t('metaTitle')} />
      <CompanyPeople state={{ onRetry: retry }} />
    </>
  );
});
