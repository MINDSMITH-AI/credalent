import { ToldUs } from '@/features/evidence-profile/components/ToldUs.tsx';
import { loadToldUs } from '@/features/evidence-profile/services/loadToldUs.ts';

/** "You told us" (AIV-P2-163): absent when no sent request asked the candidate a question. */
export async function ProfileToldUs({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const view = await loadToldUs(candidateId, jobId);
  // "Try again" reloads the page; the URL carries opaque ids only (AGENTS.md 1.2).
  return view && <ToldUs view={view} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />;
}
