import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ConfirmIdentityModel, IdentityState } from '../domain/privacyRequest.ts';
import { confirmDataRequest } from '../services/privacyRequest.ts';

/** The emailed link's one button (AIV-P5-061). */
export function useConfirmIdentityController(
  token: string,
  opened: IdentityState,
  services = { confirmDataRequest },
): ConfirmIdentityModel {
  const [state, setState] = useState(opened);
  const [pending, run] = usePending();
  return {
    state,
    pending,
    onConfirm: () =>
      void run(async () => {
        setState(await services.confirmDataRequest(token).catch(() => 'failed' as const));
      }),
  };
}
