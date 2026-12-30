import type { DeleteSubscriptionPreview } from '../domain/account.ts';
import type { PlanDeletionPreview, PlannedEnd } from '../domain/removal.ts';
import {
  cancelSubscriptionEnd,
  deleteSubscription,
  previewSubscriptionRemoval,
  restoreSubscription,
} from '../services/account.ts';
import { deletePlan, previewPlanRemoval, restorePlan } from '../services/plans.ts';
import { useReasonedAction } from './useReasonedAction.ts';

export function useDeletePlanController({
  planId,
  name,
  onDone,
}: {
  planId: string;
  name: string;
  onDone: () => void;
}) {
  const view = useReasonedAction<PlanDeletionPreview>({
    load: () => previewPlanRemoval(planId),
    confirm: (reason) => deletePlan({ planId, reason }),
    blocked: (preview) => preview.isDefault,
    onDone,
  });
  return { ...view, name };
}

export function useRestorePlanController(planId: string, onDone: () => void) {
  return useReasonedAction({ confirm: (reason) => restorePlan({ planId, reason }), onDone });
}

export function useRestoreSubscriptionController({
  workspaceId,
  subscriptionId,
  onDone,
}: {
  workspaceId: string;
  subscriptionId: string;
  onDone: () => void;
}) {
  return useReasonedAction({
    confirm: (reason) => restoreSubscription({ workspaceId, subscriptionId, reason }),
    onDone,
  });
}

export function useDeleteSubscriptionController({ workspaceId, offered }: { workspaceId: string; offered: boolean }) {
  const view = useReasonedAction<DeleteSubscriptionPreview>({
    load: () => previewSubscriptionRemoval(workspaceId),
    confirm: (reason, preview) =>
      deleteSubscription({ workspaceId, subscriptionId: preview?.subscriptionId ?? '', reason }),
  });
  return { ...view, offered };
}

export function useCancelEndController({ workspaceId, ending }: { workspaceId: string; ending: PlannedEnd | null }) {
  const view = useReasonedAction({
    confirm: (reason) => cancelSubscriptionEnd({ workspaceId, endsOn: ending?.endsOn ?? '', reason }),
  });
  return { ...view, ending };
}
