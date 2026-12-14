import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function PackNotFound() {
  return <InAppNotFound kind="pack" back="/app/jobs/:jobId/pack" />;
}
