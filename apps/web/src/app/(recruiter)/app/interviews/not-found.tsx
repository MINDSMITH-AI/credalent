import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function InterviewNotFound() {
  return <InAppNotFound kind="interview" back="/app/interviews" />;
}
