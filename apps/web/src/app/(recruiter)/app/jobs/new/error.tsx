'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Empty, PageHeader } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';

// Add a job could not load, most often the catalogue read (AIV-P2-044): no job type list from code is shown instead.
// The shared failed-load state, with this page's own words for what failed. The error itself is not shown or logged
// here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function NewJobError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('jobNew');
  const te = useTranslations('errors');
  return (
    <>
      <PageHeader title={t('title')} />
      <Card flush>
        <Empty
          level={2}
          title={t('catalogueError')}
          error={{
            icon: <TriangleAlert aria-hidden="true" className="size-5" />,
            retryLabel: te('retry'),
            onRetry: retry,
            lost: te('nothingLost'),
          }}
        />
      </Card>
    </>
  );
});
