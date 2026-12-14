import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function CompareNotFound() {
  return <InAppNotFound kind="compare" back="/app/jobs/:jobId/candidates" />;
}
