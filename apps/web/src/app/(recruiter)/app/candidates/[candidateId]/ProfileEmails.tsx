import { EmailList } from '@/features/message-candidates/components/EmailList.tsx';
import { loadEmails } from '@/features/message-candidates/services/loadEmails.ts';

/** "Emails" (AIV-P2-073): absent for members who do not send them, and when none was sent about the job. */
export async function ProfileEmails({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const emails = await loadEmails(candidateId, jobId);
  // "Try again" reloads the page; the URL carries opaque ids only (AGENTS.md 1.2).
  return emails && <EmailList emails={emails} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />;
}
