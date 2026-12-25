import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AssessFullyView } from '../domain/assessFully.ts';
import * as actions from '../services/assessFully.ts';

/**
 * "Assess fully" (AIV-P2-161): opening the preview writes nothing; Confirm is the only call to the server. Someone
 * already confirmed from this page is not sent again, and the server leaves them out too.
 */
export function useAssessFullyController(services: Pick<typeof actions, 'assessFully'> = actions): AssessFullyView {
  const router = useRouter();
  const [preview, setPreview] = useState<AssessFullyView['preview']>(null);
  const [queued, setQueued] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<number | null>(null);
  const [refused, setRefused] = useState(false);
  return {
    preview,
    queued,
    done,
    refused,
    onOpen(targets, why) {
      setPreview({ targets, why });
      setDone(null);
      setRefused(false);
    },
    onCancel: () => setPreview(null),
    async onConfirm() {
      const targets = preview?.targets.filter((t) => !queued.has(t.candidateId));
      if (!targets?.length) return;
      const result = await services.assessFully({
        targets: targets.map(({ candidateId, jobId }) => ({ candidateId, jobId })),
      });
      // Someone left the job since the preview: nothing ran; the rows are read again, as the Inbox does.
      if (!result.ok && result.error === 'refused') {
        setRefused(true);
        setPreview(null);
        router.refresh();
        return;
      }
      // Rejecting shows the card's "Nothing was changed" message and keeps the preview open.
      if (!result.ok) throw new Error(result.error);
      setQueued(new Set([...queued, ...targets.map((t) => t.candidateId)]));
      setDone(targets.length);
      setPreview(null);
      // No router.refresh(): the action's revalidatePath returns the new page, and a refresh beside it would read it twice
      // (AIV-P1-171, AIV-P1-734).
    },
  };
}
