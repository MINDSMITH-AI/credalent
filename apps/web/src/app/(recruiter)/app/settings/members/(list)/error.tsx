'use client';

import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function TeamError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('shell.nav');
  return (
    <>
      <PageHeader title={t('team')} />
      <MembersTable state={{ onRetry: retry }} />
    </>
  );
});
