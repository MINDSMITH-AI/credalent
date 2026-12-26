'use client';

import { SupportAccessCard } from '@/features/settings/components/SupportAccessCard.tsx';
import type { AccessRequestView } from '@/features/settings/domain/supportAccess.ts';
import { useSupportAccessController } from '@/features/settings/hooks/useSupportAccessController.ts';

export function SupportAccessClient({ request }: { request: AccessRequestView }) {
  return <SupportAccessCard request={request} view={useSupportAccessController(request.id, request.hours)} />;
}
