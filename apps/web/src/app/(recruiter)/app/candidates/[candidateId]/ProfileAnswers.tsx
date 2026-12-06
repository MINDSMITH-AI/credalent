import { RequestAnswers } from '@/features/evidence-profile/components/RequestAnswers.tsx';
import { loadAnswers } from '@/features/evidence-profile/services/loadAnswers.ts';

/** "Answers to your request" (AIV-P1-276): absent when no request was sent for the job. */
export async function ProfileAnswers({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const answers = await loadAnswers(candidateId, jobId);
  // "Try again" reloads the page; no #answers, since a link that only changes the fragment scrolls and loads nothing.
  // The URL carries opaque ids only (AGENTS.md 1.2).
  return answers && <RequestAnswers answers={answers} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />;
}
