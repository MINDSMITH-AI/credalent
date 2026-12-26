'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Empty, PageHeader } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function HelpError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('help');
  return (
    <>
      <PageHeader title={t('title')} />
      <Card flush>
        <Empty
          level={2}
          title={t('error.title')}
          error={{
            icon: <TriangleAlert className="size-4.5" />,
            retryLabel: t('error.retry'),
            onRetry: retry,
            lost: t('error.lost'),
          }}
        />
      </Card>
    </>
  );
});
