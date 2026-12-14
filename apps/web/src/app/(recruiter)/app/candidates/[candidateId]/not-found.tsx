import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function CandidateNotFound() {
  return <InAppNotFound kind="candidate" back="/app/candidates" />;
}
