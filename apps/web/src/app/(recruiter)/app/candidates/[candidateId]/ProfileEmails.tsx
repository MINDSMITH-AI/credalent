import { loadEmails } from '@/features/message-candidates/services/loadEmails.ts';
import { CandidateEmails } from './CandidateEmails.tsx';

/**
 * "Emails" (AIV-P2-073): absent for members who do not send them, and when none was sent about the job; a scheduled one
 * has its "Cancel" (AIV-P2-075).
 */
export async function ProfileEmails({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const emails = await loadEmails(candidateId, jobId);
  // "Try again" reloads the page; the URL carries opaque ids only (AGENTS.md 1.2).
  return emails && <CandidateEmails emails={emails} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />;
}
