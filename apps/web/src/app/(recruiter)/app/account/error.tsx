'use client';

import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';

// The connected apps could not be read (AIV-P1-228). The error itself is not shown or logged here: its message may
// carry data; the server log has it by digest.
export default withReportedError('recruiter', function AccountError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('shell.nav');
  return <RouteError title={t('account')} retry={retry} />;
});
