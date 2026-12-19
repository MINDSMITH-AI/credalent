'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { RouteError } from '@/features/status-page/components/RouteError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError(
  'ops',
  function CatalogueVersionsError({ retry }: { error: unknown; retry: () => void }) {
    const t = useTranslations('ops.catalogue');
    return <RouteError title={t('history.title')} retry={retry} />;
  },
);
