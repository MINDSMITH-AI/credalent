import { RequestAnswers } from '@/features/evidence-profile/components/RequestAnswers.tsx';
import { loadAnswers } from '@/features/evidence-profile/services/loadAnswers.ts';
import { recordCredential } from '@/features/evidence-profile/services/review.ts';

/** "Answers to your request" (AIV-P1-276): absent when no request was sent for the job. */
export async function ProfileAnswers({ candidateId, jobId }: { candidateId: string; jobId: string }) {
  const answers = await loadAnswers(candidateId, jobId);
  // Bound here with opaque ids; the evidence module authorises and checks each one again.
  const record =
    answers && answers !== 'failed'
      ? Object.fromEntries(
          answers.rows.flatMap((row) =>
            row.asked?.recordSourceId && row.href
              ? [
                  [
                    row.asked.recordSourceId,
                    recordCredential.bind(null, { candidateId, jobId, sourceId: row.asked.recordSourceId }),
                  ] as const,
                ]
              : [],
          ),
        )
      : {};
  // "Try again" reloads the page; no #answers, since a link that only changes the fragment scrolls and loads nothing.
  // The URL carries opaque ids only (AGENTS.md 1.2).
  return (
    answers && (
      <RequestAnswers answers={answers} record={record} retryHref={`/app/candidates/${candidateId}?job=${jobId}`} />
    )
  );
}
