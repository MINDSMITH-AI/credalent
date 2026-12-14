'use client';

import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { useTranslations } from '@credalent/i18n/react';
import { JobsList } from '@/features/jobs-list/components/JobsList.tsx';
import { JobsHeader } from './JobsHeader.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function JobsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations();
  return (
    <JobsList
      view={{ status: 'error', onRetry: retry }}
      header={<JobsHeader title={t('shell.nav.jobs')} intro={t('jobsList.intro')} add={t('jobsList.add')} />}
    />
  );
});
