'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Empty } from '@credalent/ui';
import { CreditCard } from 'lucide-react';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { PlanUsageHeader } from './PlanUsageClient.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function PlanError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('planUsage.error');
  return (
    <>
      <PlanUsageHeader />
      <Empty
        level={2}
        title={t('title')}
        error={{ icon: <CreditCard className="size-5" />, retryLabel: t('retry'), onRetry: retry, lost: t('lost') }}
      />
    </>
  );
});
