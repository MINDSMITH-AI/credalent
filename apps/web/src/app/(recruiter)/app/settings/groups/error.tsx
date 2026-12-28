'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Empty } from '@credalent/ui';
import { UsersRound } from 'lucide-react';
import { withReportedError } from '@/features/status-page/hooks/withReportedError.tsx';
import { GroupsHeader } from './GroupsHeader.tsx';

// The error itself is not shown or logged here: its message may carry data; the server log has it by digest.
export default withReportedError('recruiter', function GroupsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('members.groups');
  return (
    <>
      <GroupsHeader />
      <Empty
        level={2}
        title={t('error')}
        error={{ icon: <UsersRound className="size-5" />, retryLabel: t('retry'), onRetry: retry, lost: t('notLost') }}
      />
    </>
  );
});
