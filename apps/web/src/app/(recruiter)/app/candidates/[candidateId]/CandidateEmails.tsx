'use client';

import { EmailList } from '@/features/message-candidates/components/EmailList.tsx';
import type { TimelineEmail } from '@/features/message-candidates/domain/message.ts';
import { useEmailListController } from '@/features/message-candidates/hooks/useEmailListController.ts';

/** "Emails" with its one controller: "Cancel" on a scheduled email (AIV-P2-075). */
export function CandidateEmails({ emails, retryHref }: { emails: TimelineEmail[] | 'failed'; retryHref: string }) {
  return <EmailList emails={emails} retryHref={retryHref} view={useEmailListController()} />;
}
