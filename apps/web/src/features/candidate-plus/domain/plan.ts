// The candidate's own Plus, as My applications and Subscription show it (AIV-P4-006). Pure (ADR-003).
import type { PlusPlan } from '@credalent/billing';

export const PLUS_SUBSCRIPTION = '/candidates/plus';

export type PlanState = 'renews' | 'ending' | 'past_due' | 'ended';
export type MyPlan = { state: PlanState; until: Date; resumable: boolean };

/** Null for a candidate who has never had Plus. A complimentary Plus ends and cannot be resumed: nobody pays for it. */
export function myPlan({ status, plus, until, paid }: PlusPlan): MyPlan | null {
  if (!until || status === null || status === 'pending') return null;
  if (status === 'past_due') return { state: 'past_due', until, resumable: false };
  if (!plus) return { state: 'ended', until, resumable: false };
  return status === 'active'
    ? { state: 'renews', until, resumable: false }
    : { state: 'ending', until, resumable: paid };
}

/** `failed`: Stripe did not do it, and nothing changed. A page that was out of date is `done`: it is read again. */
export type ManageResult = 'done' | 'failed';

/** The plan's buttons as the controller drives them. */
export type ManagePlusModel = {
  /** The Cancel Plus dialog. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  failed: 'cancel' | 'resume' | null;
  onCancel: () => void;
  onResume: () => void;
};
