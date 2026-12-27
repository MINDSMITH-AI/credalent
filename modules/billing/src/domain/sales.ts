// What customers pay a month (AIV-P2-222), for the operator console's business dashboard. Pure. Never read by assessment
// or ranking (AGENTS.md 1.8).
import type { Feature } from './feature.ts';
import type { Plan } from './plan.ts';
import { addOnsHeld, appliedChanges, termsOn, type Change, type Terms } from './subscriptionChange.ts';
import { PLUS_PRICE } from './subscription.ts';
import { invoiceFor, vatOn, type SubscriptionPeriod } from './workspaceSubscription.ts';
import type { VatTreatment } from './vat.ts';

/** Why a Plus member left, in the artboard's words. */
export const LEAVE_REASONS = ['found_job', 'too_expensive', 'not_used', 'missing', 'other'] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

/** What a company pays from a day on: `netMinor` a month before VAT, of which `planMinor` is the plan itself. */
export type SalesStep = { from: string; planId: string; planName: string; netMinor: number; planMinor: number };
export type CompanySales = {
  workspaceId: string;
  startsOn: string;
  /** The first day it no longer pays; null while it does. */
  endsOn: string | null;
  /** Oldest first; the last one whose day has come is what it pays. */
  steps: SalesStep[];
};
export type PlusSales = {
  id: string;
  startedOn: string;
  endedOn: string | null;
  netMinor: number;
  leaveReason: LeaveReason | null;
  example: boolean;
};

/**
 * The Gulf calendar day of `at`: UTC+4 all year, so a fixed offset is exact. `@credalent/ops` has the same; it is not
 * imported, because ops may read billing and the two would then depend on each other.
 */
export const gulfDay = (at: Date): string => new Date(at.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

/** Plus a month without the VAT it includes, at the UAE rate in force on `day`. Throws `SubscriptionError('vat_missing')`. */
export const plusNetMinor = (rules: readonly VatTreatment[], day: string): number =>
  // `vatOn` answers a standard rate only, never null.
  Math.round((PLUS_PRICE.amountMinor * 10_000) / (10_000 + (vatOn(rules, day).rateBp as number)));

/** Every price a subscription has had. A yearly price counts a twelfth a month. */
export function salesSteps(
  sub: Terms & { startsOn: string; period: SubscriptionPeriod; vatRateBp: number },
  changes: readonly Change[],
  addOnKeys: readonly string[],
  planOf: (id: string) => Plan,
  master: readonly Pick<Feature, 'key' | 'label'>[],
): SalesStep[] {
  const last = changes.reduce((day, change) => (change.effectiveOn > day ? change.effectiveOn : day), sub.startsOn);
  const days = [...new Set([sub.startsOn, ...appliedChanges(changes, last).map((change) => change.effectiveOn)])]
    .filter((day) => day >= sub.startsOn)
    .toSorted();
  const months = sub.period === 'yearly' ? 12 : 1;
  return days.map((from) => {
    const terms = termsOn(sub, changes, from);
    const plan = planOf(terms.planId);
    const held = addOnsHeld(addOnKeys, changes, from, (planId, key) => planOf(planId).features[key]?.kind === 'addon');
    const addOns = held.flatMap((key) => {
      const offered = plan.features[key];
      return offered?.kind === 'addon'
        ? [{ key, label: master.find((f) => f.key === key)?.label ?? key, price: offered.price }]
        : [];
    });
    // The rate agreed at the start; only the net is used.
    const vat = { rateBp: sub.vatRateBp } as VatTreatment;
    const net = (keys: typeof addOns, members: number) =>
      invoiceFor(plan, { members, period: sub.period }, keys, vat, from).net.amountMinor;
    const included = plan.membersIncluded === 'unlimited' ? terms.members : (plan.membersIncluded ?? terms.members);
    return {
      from,
      planId: plan.id,
      planName: plan.name,
      netMinor: Math.round(net(addOns, terms.members) / months),
      planMinor: Math.round(net([], Math.min(terms.members, included)) / months),
    };
  });
}
