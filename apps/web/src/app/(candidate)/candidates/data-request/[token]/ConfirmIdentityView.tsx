'use client';

import { ConfirmIdentity } from '@/features/candidate-account/components/ConfirmIdentity.tsx';
import type { IdentityState } from '@/features/candidate-account/domain/privacyRequest.ts';
import { useConfirmIdentityController } from '@/features/candidate-account/hooks/useConfirmIdentityController.ts';

export function ConfirmIdentityView({
  token,
  opened,
  kind,
}: {
  token: string;
  opened: IdentityState;
  kind?: 'export' | 'correct' | undefined;
}) {
  return <ConfirmIdentity kind={kind} model={useConfirmIdentityController(token, opened)} />;
}
