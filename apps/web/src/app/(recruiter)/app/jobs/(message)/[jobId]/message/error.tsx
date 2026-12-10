'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function MessageError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-body text-text">
      {t('messageCandidates.loadFailed')}
      <Button size="compact" onClick={retry}>
        {t('access.retry')}
      </Button>
    </div>
  );
});
