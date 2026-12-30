// What a workspace may use (AIV-P5-042, ADR-023): the plan it reads, then its add-ons, then its live overrides. Pure.
// Paying never changes ranking: nothing that scores or ranks imports this (AGENTS.md 1.8).
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { Feature } from './feature.ts';
import { withinLimit, type Limit, type Money, type Plan } from './plan.ts';
import { liveOverrides, type Override } from './subscriptionExtras.ts';

/**
 * Every feature key the code may ask about: the seeded master's (checked by `tests/architecture`). A migration that seeds
 * a feature adds its key here. A feature an operator adds in the console has no code asking about it, so it is not listed.
 */
export const FEATURE_KEYS = [
  'core.members',
  'core.jobs',
  'intake.email',
  'intake.outlook',
  'intake.cvs',
  'evidence.checks',
  'evidence.authorship',
  'interviews.calendar',
  'interviews.live',
  'lang.arabic',
  'brand.workspace',
  'packs.client',
  'brand.domain',
  'auth.sso',
  'export.audit',
  'api.access',
  'api.connector',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/**
 * Where a value came from. `plan`: the running subscription's plan (its members count too); `default-plan`: the plan an
 * operator marked, read with no running subscription; `add-on` and `override`: the subscription; `not-held`: the plan
 * read holds no value for the key (ADR-023 point 10); `no-default`: no plan is marked, so everything is granted
 * (point 9); `always`: a key nothing ever locks (point 14); `pilot`: the pilot switch.
 */
export type EntitlementSource =
  'plan' | 'default-plan' | 'add-on' | 'override' | 'not-held' | 'no-default' | 'always' | 'pilot';

/**
 * One feature for one workspace. A limit or quota nothing holds is `value: 'unlimited'`, as is a held "no limit", so a
 * caller never needs the feature's type to tell it from a switch. Only the pilot, `no-default` and `always` answer a
 * limit's key with `on`. A held 0 is still `limit` or `quota`. `overage` is the price of one unit above a quota where the
 * plan read sells it (AIV-P5-081): then the quota never stops work, and the meter bills what runs above it.
 */
export type Entitlement =
  | { kind: 'on' | 'off'; source: EntitlementSource }
  | { kind: 'limit' | 'quota'; value: Limit; source: EntitlementSource; overage?: Money };

/** By feature key, for every key of the master. */
export type WorkspaceEntitlements = Readonly<Record<FeatureKey, Entitlement>>;

/** `quota_reached` covers a reached limit too, and is only ever answered when the caller says how much is used. */
export type EntitlementAnswer = 'allowed' | 'feature_not_in_plan' | 'quota_reached';

/** A workspace's subscription as the calculation reads it. */
export type EntitlementSubscription = {
  planId: string;
  members: number;
  /** A Gulf day, `YYYY-MM-DD`: nothing is read from the subscription before it. */
  startsOn: string;
  /** The first Gulf day it no longer counts; absent or null while it has no end. An operator records it (AIV-P5-079). */
  endsOn?: string | null;
  addOns: readonly string[];
  overrides: readonly Override[];
};

/** Whether the subscription counts at `now`: started, and not yet at its end day. */
export function subscriptionRuns(
  { startsOn, endsOn }: Pick<EntitlementSubscription, 'startsOn' | 'endsOn'>,
  now: Date,
): boolean {
  const today = gulfDay(now);
  return startsOn <= today && (!endsOn || today < endsOn);
}

/** The pilot switch (ADR-023 point 1): every key on, no limit or quota, whatever is stored. */
export const pilotEntitlements = (): WorkspaceEntitlements =>
  Object.fromEntries(FEATURE_KEYS.map((key) => [key, { kind: 'on', source: 'pilot' }])) as Record<
    FeatureKey,
    Entitlement
  >;

const numberKind = (feature: Feature) => (feature.type === 'monthly_quota' ? 'quota' : 'limit');

function planValue(feature: Feature, plan: Plan, subscription: EntitlementSubscription | null): Entitlement {
  const { key } = feature;
  const source = subscription ? 'plan' : 'default-plan';
  const unheld: Entitlement = { kind: numberKind(feature), value: 'unlimited', source: 'not-held' };
  if (key === 'core.members' || key === 'core.jobs') {
    let value = key === 'core.members' ? plan.membersIncluded : plan.liveJobs;
    // The seats the subscription has win over the plan's count, unless the plan has no limit.
    if (key === 'core.members' && subscription && value !== 'unlimited') value = subscription.members;
    // The plan row is a limit whatever type the master gives these two.
    return value === null ? { ...unheld, kind: 'limit' } : { kind: 'limit', value, source };
  }
  const held = plan.features[key];
  // ADR-023 point 10: a missing limit or quota applies none, a missing switch reads Off.
  if (!held) {
    const numeric = feature.type === 'limit' || feature.type === 'monthly_quota';
    return numeric ? unheld : { kind: 'off', source: 'not-held' };
  }
  if (held.kind === 'number')
    return { kind: numberKind(feature), value: held.value, source, ...(held.overage && { overage: held.overage }) };
  // An add-on on offer is not bought: Off until the subscription takes it.
  return { kind: held.kind === 'on' ? 'on' : 'off', source };
}

/**
 * `plan` is the one the workspace reads: the running subscription's, else the operator's default, else null.
 * `subscription` is null unless it runs (`subscriptionRuns`): an ended one's add-ons and overrides do not count.
 */
export function workspaceEntitlements({
  master,
  plan,
  subscription,
  now,
}: {
  master: readonly Feature[];
  plan: Plan | null;
  subscription: EntitlementSubscription | null;
  now: Date;
}): WorkspaceEntitlements {
  const overrides = new Map(liveOverrides(subscription?.overrides ?? [], now).map((o) => [o.featureKey, o.value]));
  const of = (feature: Feature): Entitlement => {
    // ADR-023 point 14: a score cites authorship checks (AGENTS.md 1.6), so no plan, override or default locks them.
    if (feature.key === 'evidence.authorship') return { kind: 'on', source: 'always' };
    // ADR-023 point 9: until an operator marks a default plan, everything is granted.
    if (!plan) return { kind: 'on', source: 'no-default' };
    const agreed = overrides.get(feature.key);
    if (agreed?.kind === 'number') {
      // An agreed number changes the quota, not whether the plan sells overage or at what price.
      const sold = plan.features[feature.key];
      const overage = sold?.kind === 'number' ? sold.overage : undefined;
      return { kind: numberKind(feature), value: agreed.value, source: 'override', ...(overage && { overage }) };
    }
    if (agreed) return { kind: agreed.kind, source: 'override' };
    if (subscription?.addOns.includes(feature.key)) return { kind: 'on', source: 'add-on' };
    return planValue(feature, plan, subscription);
  };
  return Object.fromEntries(master.map((feature) => [feature.key, of(feature)])) as Record<FeatureKey, Entitlement>;
}

/**
 * Whether `after` gives less than `before`: a switch that turns off, or a lower limit or quota (AIV-P5-079: what locks
 * when a subscription ends). Only new actions lock; nothing a workspace already has is taken away (ADR-023 point 6).
 */
export function givesLess(before: Entitlement, after: Entitlement): boolean {
  if (before.kind === 'off') return false;
  if (after.kind === 'off') return true;
  // No limit, or a quota that sells what is above it, never stops a new action (AIV-P5-081).
  if (!('value' in after) || after.value === 'unlimited' || after.overage) return false;
  // A quota that sold overage never stopped one either: any number without it is less.
  return !('value' in before) || before.value === 'unlimited' || !!before.overage || after.value < before.value;
}

/** Whether the workspace has the feature at all: switched on, or a limit or quota above 0 (or none). */
export const gives = (entitlement: Entitlement): boolean =>
  entitlement.kind !== 'off' &&
  // A quota of 0 that sells what is above it still lets the work run, billed.
  (!('value' in entitlement) || entitlement.value === 'unlimited' || entitlement.value > 0 || !!entitlement.overage);

/**
 * The answer for one entitlement; `undefined` (a key the master does not know) is refused. `used` is how much the caller
 * counts as used so far: without it nothing is ever reached. The meters count the monthly quotas (AIV-P5-045). A quota
 * whose plan sells overage is never reached: the work runs and is billed (AIV-P5-081).
 */
export function answerFor(entitlement: Entitlement | undefined, used?: number): EntitlementAnswer {
  if (!entitlement || entitlement.kind === 'off') return 'feature_not_in_plan';
  if (!('value' in entitlement) || used === undefined || entitlement.overage) return 'allowed';
  return withinLimit(entitlement.value, used) ? 'allowed' : 'quota_reached';
}
