import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function MessageNotFound() {
  return <InAppNotFound kind="message" back="/app/jobs/:jobId/candidates" />;
}
