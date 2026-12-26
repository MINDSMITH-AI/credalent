import { InAppNotFound, inAppNotFoundMetadata } from '@/features/status-page/components/InAppNotFound.tsx';

export const generateMetadata = inAppNotFoundMetadata;

export default function HelpRequestNotFound() {
  return <InAppNotFound kind="supportRequest" back="/app/help" />;
}
