// The candidate's own Plus, as My applications and Subscription show it (AIV-P4-006). Pure (ADR-003).
import type { PlusPlan } from '@credalent/billing';

export const PLUS_SUBSCRIPTION = '/candidates/plus';

export type PlanState = 'pending' | 'renews' | 'ending' | 'past_due' | 'ended';
export type MyPlan = { state: PlanState; until: Date; paid: boolean };

/** Null for a candidate who has never tried to buy Plus. A complimentary Plus is not `paid`: it ends, with no price. */
export function myPlan({ status, plus, until, paid }: PlusPlan): MyPlan | null {
  if (!until || status === null) return null;
  if (status === 'pending' || status === 'past_due') return { state: status, until, paid };
  if (!plus) return { state: 'ended', until, paid };
  return { state: status === 'active' ? 'renews' : 'ending', until, paid };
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
