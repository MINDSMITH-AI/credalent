import type { ModerationDecision } from '@credalent/jobs';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { decisionErrors, decisionRequest, type ListingDecisionView, type QueueItem } from '../domain/moderation.ts';
import { decideListing } from '../services/decideListing.ts';

/**
 * One flagged listing's decision (AIV-P5-026): the choice, the owner's message and reason, and the preview, which opens
 * only once the required fields are filled. Nothing is sent until Confirm; a refusal rejects, so the card says nothing
 * changed and stays open. `onDecided` runs once the decision is recorded, before the queue reloads without the listing.
 */
export function useListingDecisionController(
  item: Pick<QueueItem, 'workspaceId' | 'jobId' | 'flags'>,
  onDecided: () => void,
): ListingDecisionView {
  const router = useRouter();
  const [decision, setDecision] = useState<ModerationDecision | null>(null);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [open, setOpen] = useState(false);
  const errors = decisionErrors(decision, message, reason);
  return {
    decision,
    onDecisionChange: setDecision,
    message,
    onMessageChange: setMessage,
    reason,
    onReasonChange: setReason,
    errors: reviewed ? errors : { decision: false, message: false, reason: false },
    open,
    onOpenChange: (next) => {
      setReviewed(true);
      // Blank required fields show as errors on the card, and the preview stays shut: nothing changes.
      setOpen(next && !errors.decision && !errors.message && !errors.reason);
    },
    onConfirm: async () => {
      if (decision === null) return;
      await decideListing(decisionRequest(item, decision, message, reason));
      setOpen(false);
      onDecided();
      router.refresh();
    },
  };
}
