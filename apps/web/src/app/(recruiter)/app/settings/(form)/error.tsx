'use client';

import { RouteError } from '@/features/status-page/components/RouteError.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function SettingsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('settings');
  return <RouteError title={t('title')} retry={retry} />;
});
