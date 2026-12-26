import { useState } from 'react';
import { usePending } from '@/features/pending/index.ts';
import type { AccessResult, AccessView } from '../domain/supportAccess.ts';
import { askAccess, askAccessFromRequest, takeBackAccess } from '../services/supportAccess.ts';

/** Asks from the workspace's page or from a support request; either way the panel is read again. */
export function useSupportAccessController(target: { workspaceId: string; requestId?: string }): AccessView {
  const [busy, run] = usePending();
  const [error, setError] = useState<AccessResult['error']>();
  const send = (work: () => Promise<AccessResult>) =>
    void run(async () => {
      setError(undefined);
      try {
        setError((await work()).error);
      } catch {
        setError('failed');
      }
    });
  return {
    busy,
    error,
    onAsk: (reason) => {
      if (!reason.trim()) return setError('reason_required');
      send(() =>
        target.requestId
          ? askAccessFromRequest({ requestId: target.requestId, reason })
          : askAccess({ workspaceId: target.workspaceId, reason }),
      );
    },
    onTakeBack: () => send(() => takeBackAccess(target.workspaceId)),
  };
}
