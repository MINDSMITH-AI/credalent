import type { AppealOutcome } from '@credalent/jobs';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AppealDecisionView, AppealItem } from '../domain/moderation.ts';
import { decideAppeal } from '../services/decideAppeal.ts';

/** One appeal's outcome and reason (AIV-P5-062); the preview and Confirm work as `useListingDecisionController`'s do. */
export function useAppealDecisionController(
  { workspaceId, jobId, decisionId, flags }: Pick<AppealItem, 'workspaceId' | 'jobId' | 'decisionId' | 'flags'>,
  onDecided: () => void,
): AppealDecisionView {
  const router = useRouter();
  const [outcome, setOutcome] = useState<AppealOutcome | null>(null);
  const [reason, setReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [open, setOpen] = useState(false);
  const errors = { outcome: outcome === null, reason: !reason.trim() };
  return {
    outcome,
    onOutcomeChange: setOutcome,
    reason,
    onReasonChange: setReason,
    errors: reviewed ? errors : { outcome: false, reason: false },
    open,
    onOpenChange: (next) => {
      setReviewed(true);
      setOpen(next && !errors.outcome && !errors.reason);
    },
    onConfirm: async () => {
      if (outcome === null) return;
      await decideAppeal({ workspaceId, jobId, decisionId, shown: flags, outcome, reason });
      setOpen(false);
      onDecided();
      router.refresh();
    },
  };
}
