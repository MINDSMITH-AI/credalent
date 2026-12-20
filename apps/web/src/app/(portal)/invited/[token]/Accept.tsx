'use client';

import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { AcceptInvitation } from '@/features/invitations/components/AcceptInvitation.tsx';
import type { AcceptView } from '@/features/invitations/domain/invitation.ts';
import { useAcceptController } from '@/features/invitations/hooks/useAcceptController.ts';

export function Accept({ token, view }: { token: string; view: AcceptView }) {
  const model = useAcceptController(token, view);
  return (
    <PortalFrame>
      <AcceptInvitation model={model} />
    </PortalFrame>
  );
}
