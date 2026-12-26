'use client';

import { SupportAccessCard } from '@/features/settings/components/SupportAccessCard.tsx';
import type { AccessRequestView } from '@/features/settings/domain/supportAccess.ts';
import { useSupportAccessController } from '@/features/settings/hooks/useSupportAccessController.ts';
import { RequestView } from '@/features/support/components/RequestView.tsx';
import type { RequestDetail } from '@/features/support/domain/help.ts';
import { useRequestController } from '@/features/support/hooks/useRequestController.ts';

export function RequestClient({ request, access }: { request: RequestDetail; access?: AccessRequestView | null }) {
  return (
    <RequestView
      request={request}
      view={useRequestController(request.id)}
      access={access && <Access request={access} />}
      accessWaits={access?.status === 'requested' && !access.operatorSelf}
    />
  );
}

function Access({ request }: { request: AccessRequestView }) {
  return <SupportAccessCard request={request} view={useSupportAccessController(request.id, request.hours)} />;
}
