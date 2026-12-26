'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, PageHeader } from '@credalent/ui';
import { NotificationStatus } from '@/features/notifications/components/NotificationList.tsx';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function NotificationsError({ retry }) {
  const t = useTranslations();
  return (
    <>
      <PageHeader title={t('shell.nav.notifications')} description={t('bell.lead')} />
      <Card flush>
        <NotificationStatus failed onRetry={retry} />
      </Card>
    </>
  );
});
