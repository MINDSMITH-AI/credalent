// What one workspace takes on top of its plan (AIV-P5-041): the plan's add-ons, and agreed overrides that end. Pure.
// Entitlements (#1356) read it as "plan value, then add-ons, then live overrides"; assessment and ranking never do (1.8).
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { Feature } from './feature.ts';
import { PLAN_ROW_FEATURES, type Money, type Plan } from './plan.ts';
import { isIsoDay } from './vat.ts';
import { SubscriptionError } from './subscriptionError.ts';

export type OverrideValue = { kind: 'number'; value: number } | { kind: 'on' } | { kind: 'off' };

/** A value agreed for one workspace instead of the plan's, on through its last day `endsOn` (Gulf day, `YYYY-MM-DD`). */
export type Override = { featureKey: string; value: OverrideValue; endsOn: string };

/** An add-on the workspace takes, with the plan's price a month for it. */
export type AddOn = { key: string; label: string; price: Money };

const MAX_PLAN_ROW = 10_000; // as plan.ts: Members and Live jobs, at least 1
const MAX_LIMIT = 1_000_000; // as plan.ts: any other limit or quota

/**
 * Checks the add-ons and overrides against the plan and the feature master. Throws `SubscriptionError` with the feature's
 * key: `addon_not_offered` (the plan does not offer it as an add-on), `override_unknown`, `override_value_invalid`,
 * `override_ends_on_required`, `override_ends_on_invalid` (before the start day), `override_conflict` (the same feature
 * twice, or also taken as an add-on).
 */
export function checkExtras(
  { addOns, overrides, startsOn }: { addOns: readonly string[]; overrides: readonly Override[]; startsOn: string },
  plan: Pick<Plan, 'features'>,
  master: readonly Feature[],
): { addOns: AddOn[]; overrides: Override[] } {
  const byKey = new Map(master.map((feature) => [feature.key, feature]));
  const taken = [...new Set(addOns)].map((key) => {
    const offered = plan.features[key];
    const feature = byKey.get(key);
    if (!feature || offered?.kind !== 'addon') throw new SubscriptionError('addon_not_offered', key);
    return { key, label: feature.label, price: offered.price };
  });
  const seen = new Set(taken.map((addOn) => addOn.key));
  const agreed = overrides.map(({ featureKey, value, endsOn }) => {
    const feature = byKey.get(featureKey);
    if (!feature) throw new SubscriptionError('override_unknown', featureKey);
    if (seen.has(featureKey)) throw new SubscriptionError('override_conflict', featureKey);
    seen.add(featureKey);
    const planRow = (PLAN_ROW_FEATURES as readonly string[]).includes(featureKey);
    const numeric = planRow || feature.type === 'limit' || feature.type === 'monthly_quota';
    const valid =
      value.kind === 'number'
        ? numeric &&
          Number.isInteger(value.value) &&
          value.value >= (planRow ? 1 : 0) &&
          value.value <= (planRow ? MAX_PLAN_ROW : MAX_LIMIT)
        : !numeric;
    if (!valid) throw new SubscriptionError('override_value_invalid', featureKey);
    if (!endsOn) throw new SubscriptionError('override_ends_on_required', featureKey);
    if (!isIsoDay(endsOn) || endsOn < startsOn) throw new SubscriptionError('override_ends_on_invalid', featureKey);
    return { featureKey, value, endsOn };
  });
  return { addOns: taken, overrides: agreed };
}

/**
 * The overrides still on at `now`: through the end of the last Gulf day. Evaluated when read (ADR-023 point 4), so the
 * plan's value comes back with no job having run.
 */
export function liveOverrides(overrides: readonly Override[], now: Date): Override[] {
  const today = gulfDay(now);
  return overrides.filter((override) => override.endsOn >= today);
}
