'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { Inbox } from '@/features/inbox/components/Inbox.tsx';
import { PageHeader } from '@credalent/ui';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function InboxError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations();
  return (
    <>
      <PageHeader title={t('shell.nav.inbox')} />
      <Inbox view={{ status: 'error', onRetry: retry }} />
    </>
  );
});
