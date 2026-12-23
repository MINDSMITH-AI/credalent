// What a workspace may use (AIV-P5-042, ADR-023): the plan it reads, then its add-ons, then its live overrides. Pure.
// Paying never changes ranking: nothing that scores or ranks imports this (AGENTS.md 1.8).
import type { Feature } from './feature.ts';
import { withinLimit, type Limit, type Plan } from './plan.ts';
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
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/**
 * Where a value came from. `plan`: the subscribed or default plan's own value (the subscription's members count too);
 * `add-on` and `override`: the subscription; `default`: nothing holds a value (no default plan is marked, or the plan
 * read has none for this key, ADR-023 points 9 and 10); `pilot`: the pilot switch.
 */
export type EntitlementSource = 'plan' | 'add-on' | 'override' | 'default' | 'pilot';

/**
 * One feature for one workspace. `on` also means "no limit or quota applies" for a key whose type is a limit or a quota
 * that nothing holds; a held "no limit" is `value: 'unlimited'`, never a number. A held 0 is still `limit` or `quota`.
 */
export type Entitlement =
  | { kind: 'on' | 'off'; source: EntitlementSource }
  | { kind: 'limit' | 'quota'; value: Limit; source: EntitlementSource };

/** By feature key, for every key of the master. */
export type WorkspaceEntitlements = Readonly<Record<FeatureKey, Entitlement>>;

/** `quota_reached` covers a reached limit too, and is only ever answered when the caller says how much is used. */
export type EntitlementAnswer = 'allowed' | 'feature_not_in_plan' | 'quota_reached';

/** A workspace's subscription as the calculation reads it. */
export type EntitlementSubscription = {
  planId: string;
  members: number;
  /** A UTC day, `YYYY-MM-DD`: nothing is read from the subscription before it. */
  startsOn: string;
  /** The first UTC day it no longer counts; absent or null while it has no end. Stored by AIV-P5-079 (#1839). */
  endsOn?: string | null;
  addOns: readonly string[];
  overrides: readonly Override[];
};

/** Whether the subscription counts at `now`: started, and not yet at its end day. */
export function subscriptionRuns(
  { startsOn, endsOn }: Pick<EntitlementSubscription, 'startsOn' | 'endsOn'>,
  now: Date,
): boolean {
  const today = now.toISOString().slice(0, 10);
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
  if (key === 'core.members' || key === 'core.jobs') {
    let value = key === 'core.members' ? plan.membersIncluded : plan.liveJobs;
    // The seats the subscription has win over the plan's count; a plan with no limit stays without one.
    if (key === 'core.members' && subscription && value !== 'unlimited') value = subscription.members;
    return value === null ? { kind: 'on', source: 'default' } : { kind: 'limit', value, source: 'plan' };
  }
  const held = plan.features[key];
  // ADR-023 point 10: a missing limit or quota applies none, a missing switch reads Off.
  if (!held) {
    const numeric = feature.type === 'limit' || feature.type === 'monthly_quota';
    return { kind: numeric ? 'on' : 'off', source: 'default' };
  }
  if (held.kind === 'number') return { kind: numberKind(feature), value: held.value, source: 'plan' };
  // An add-on on offer is not bought: Off until the subscription takes it.
  return { kind: held.kind === 'on' ? 'on' : 'off', source: 'plan' };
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
    // ADR-023 point 9: until an operator marks a default plan, everything is granted.
    if (!plan) return { kind: 'on', source: 'default' };
    const agreed = overrides.get(feature.key);
    if (agreed?.kind === 'number') return { kind: numberKind(feature), value: agreed.value, source: 'override' };
    if (agreed) return { kind: agreed.kind, source: 'override' };
    if (subscription?.addOns.includes(feature.key)) return { kind: 'on', source: 'add-on' };
    return planValue(feature, plan, subscription);
  };
  return Object.fromEntries(master.map((feature) => [feature.key, of(feature)])) as Record<FeatureKey, Entitlement>;
}

/**
 * The answer for one entitlement; `undefined` (a key the master does not know) is refused. `used` is how much the caller
 * counts as used so far: without it nothing is ever reached. No module counts usage yet (AIV-P5-045).
 */
export function answerFor(entitlement: Entitlement | undefined, used?: number): EntitlementAnswer {
  if (!entitlement || entitlement.kind === 'off') return 'feature_not_in_plan';
  if (!('value' in entitlement) || used === undefined) return 'allowed';
  return withinLimit(entitlement.value, used) ? 'allowed' : 'quota_reached';
}
