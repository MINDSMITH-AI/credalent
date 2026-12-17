import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';
import { mayOpen } from '@/features/shell/services/request.ts';

export const generateMetadata = inAppNotFoundMetadata;

// Hiring owners and interviewers cannot open the Candidates list (they reach people through their jobs), so their way
// back is the desk, never a refusal.
export default async function CandidateNotFound() {
  const list = await mayOpen('candidates').catch(() => false);
  return list ? (
    <InAppNotFound kind="candidate" back="/app/candidates" />
  ) : (
    <InAppNotFound kind="candidateDesk" back="/app" />
  );
}
