import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function AppealNotFound() {
  return <InAppNotFound kind="appeal" back="/app/jobs/:jobId" />;
}
