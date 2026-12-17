import { runFirstPass } from '@/features/inbox';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FirstPassRowView, FirstPassTarget } from '../domain/firstPass.ts';

/**
 * "Run first pass" for one candidate (AIV-P1-496): opening the preview writes nothing; Confirm is the only call to the
 * server. A second Confirm for the same candidate is ignored here and left out again by the server.
 */
export function useRunFirstPassController(
  services: { runFirstPass: typeof runFirstPass } = { runFirstPass },
): FirstPassRowView {
  const router = useRouter();
  const [target, setTarget] = useState<FirstPassTarget | null>(null);
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const [queued, setQueued] = useState<ReadonlySet<string>>(new Set());
  return {
    openFor: target?.candidateId ?? null,
    queued,
    refused,
    onOpen: setTarget,
    onCancel: () => setTarget(null),
    async onConfirm() {
      if (!target || queued.has(target.candidateId)) return;
      const result = await services.runFirstPass({
        targets: [{ candidateId: target.candidateId, jobId: target.jobId }],
      });
      // Someone left the job since the preview: nothing ran; the rows are read again, as the Inbox does.
      if (!result.ok && result.error === 'refused') {
        setRefused(new Set([...refused, target.candidateId]));
        setTarget(null);
        router.refresh();
        return;
      }
      // Rejecting shows the card's "Nothing was changed" message and keeps the preview open.
      if (!result.ok) throw new Error(result.error);
      setQueued(new Set([...queued, target.candidateId]));
      setTarget(null);
      router.refresh();
    },
  };
}
