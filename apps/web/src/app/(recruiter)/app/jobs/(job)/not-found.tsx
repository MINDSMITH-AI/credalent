import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

// A job id the workspace does not have, from another workspace or none at all: one 404, so an id says nothing.
export default function JobNotFound() {
  return <InAppNotFound kind="job" back="/app/jobs" />;
}
