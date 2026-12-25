import { ToldUs } from '@/features/evidence-profile/components/ToldUs.tsx';
import { loadToldUs } from '@/features/evidence-profile/services/loadToldUs.ts';
import { reviewWorkSample } from '@/features/evidence-profile/services/review.ts';

/** "You told us" (AIV-P2-163): absent when no sent request asked the candidate a question. */
export async function ProfileToldUs({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const view = await loadToldUs(candidateId, jobId);
  const review =
    view && view !== 'failed'
      ? Object.fromEntries(
          view.rows.flatMap((row) =>
            row.toReview
              ? [[row.id, reviewWorkSample.bind(null, { candidateId, jobId, questionId: row.id })] as const]
              : [],
          ),
        )
      : {};
  // "Try again" reloads the page; the URL carries opaque ids only (AGENTS.md 1.2).
  return view && <ToldUs view={view} review={review} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />;
}
