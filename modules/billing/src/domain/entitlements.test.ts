import { describe, expect, it } from 'vitest';
import {
  answerFor,
  FEATURE_KEYS,
  gives,
  givesLess,
  pilotEntitlements,
  subscriptionRuns,
  workspaceEntitlements,
  type EntitlementSubscription,
  type FeatureKey,
} from './entitlements.ts';
import type { Feature, FeatureType } from './feature.ts';
import type { Plan } from './plan.ts';

// AIV-P5-042: the combination rules (ADR-023 points 9 and 10). Synthetic cast: Gulf Talent Partners on Team.

const feature = (key: FeatureKey | 'platform.new', type: FeatureType): Feature => ({
  key,
  label: key,
  group: 'platform',
  type,
  routes: ['/x'],
});
const master = [
  feature('core.members', 'limit'),
  feature('core.jobs', 'limit'),
  feature('intake.email', 'on_off'),
  feature('intake.cvs', 'monthly_quota'),
  feature('evidence.checks', 'monthly_quota'),
  feature('interviews.live', 'on_off_addon'),
  feature('lang.arabic', 'addon'),
  feature('packs.client', 'on_off'),
];

const team: Plan = {
  id: 'team',
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
  pricing: 'list',
  price: { amountMinor: 145_000, currency: 'AED' },
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: null,
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  status: 'on_sale',
  isDefault: false,
  updatedAt: '2026-11-01T00:00:00.000Z',
  features: {
    'evidence.checks': { kind: 'number', value: 500 },
    'interviews.live': { kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } },
    'lang.arabic': { kind: 'off' },
    'packs.client': { kind: 'off' },
  },
};

const subscription: EntitlementSubscription = {
  planId: 'team',
  members: 10,
  startsOn: '2026-12-01',
  addOns: [],
  overrides: [],
};
const agreed = { featureKey: 'packs.client', value: { kind: 'on' as const }, endsOn: '2027-03-31' };

const work = (
  change: Partial<EntitlementSubscription> = {},
  { plan = team as Plan | null, at = '2027-01-15T09:00:00Z', subscribed = true } = {},
) =>
  workspaceEntitlements({
    master,
    plan,
    subscription: subscribed ? { ...subscription, ...change } : null,
    now: new Date(at),
  });

describe('Plan, add-ons and overrides combine', () => {
  it.each([
    ['no add-ons or overrides, plan Live jobs 5', {}, 'core.jobs', { kind: 'limit', value: 5, source: 'plan' }],
    ['the add-on', { addOns: ['interviews.live'] }, 'interviews.live', { kind: 'on', source: 'add-on' }],
    ['an agreed override', { overrides: [agreed] }, 'packs.client', { kind: 'on', source: 'override' }],
    ['nothing extra', {}, 'packs.client', { kind: 'off', source: 'plan' }],
    ['an add-on on offer, not taken', {}, 'interviews.live', { kind: 'off', source: 'plan' }],
    ['a monthly quota', {}, 'evidence.checks', { kind: 'quota', value: 500, source: 'plan' }],
  ] as const)('%s', (_name, change, key, expected) => {
    expect(work({ ...change })[key]).toEqual(expected);
  });

  it('an agreed number wins over the plan, and keeps the kind of the feature', () => {
    const got = work({
      overrides: [
        { featureKey: 'evidence.checks', value: { kind: 'number', value: 900 }, endsOn: '2027-03-31' },
        { featureKey: 'core.members', value: { kind: 'number', value: 25 }, endsOn: '2027-03-31' },
      ],
    });
    expect(got['evidence.checks']).toEqual({ kind: 'quota', value: 900, source: 'override' });
    expect(got['core.members']).toEqual({ kind: 'limit', value: 25, source: 'override' });
  });

  // AIV-P5-081. SAFETY: mutation check: left `overage` off the override's entitlement -> the agreed-number line failed
  it('a plan that sells overage says so with its price, and an agreed number keeps it', () => {
    const overage = { amountMinor: 400, currency: 'AED' } as const;
    const plan: Plan = {
      ...team,
      features: { ...team.features, 'evidence.checks': { kind: 'number', value: 500, overage } },
    };
    expect(work({}, { plan })['evidence.checks']).toEqual({ kind: 'quota', value: 500, source: 'plan', overage });
    const agreedNumber = {
      featureKey: 'evidence.checks',
      value: { kind: 'number' as const, value: 900 },
      endsOn: '2027-03-31',
    };
    expect(work({ overrides: [agreedNumber] }, { plan })['evidence.checks']).toEqual({
      kind: 'quota',
      value: 900,
      source: 'override',
      overage,
    });
    // An override on a plan that sells none sells none.
    expect(work({ overrides: [agreedNumber] })['evidence.checks']).not.toHaveProperty('overage');
  });

  it('an override wins over an add-on for the same key', () => {
    const off = { featureKey: 'interviews.live', value: { kind: 'off' as const }, endsOn: '2027-03-31' };
    expect(work({ addOns: ['interviews.live'], overrides: [off] })['interviews.live']).toEqual({
      kind: 'off',
      source: 'override',
    });
  });

  // SAFETY: mutation check: replaced liveOverrides(...) with the stored overrides -> this test failed (on from override)
  it('an override that has ended no longer counts: on through its last Gulf day, then the plan value', () => {
    expect(work({ overrides: [agreed] }, { at: '2027-03-31T19:59:59Z' })['packs.client'].kind).toBe('on');
    expect(work({ overrides: [agreed] }, { at: '2027-03-31T20:00:00Z' })['packs.client']).toEqual({
      kind: 'off',
      source: 'plan',
    });
  });
});

describe('Members and Live jobs come from the plan row', () => {
  it("the subscription's members count wins over the plan's", () => {
    expect(work({ members: 12 })['core.members']).toEqual({ kind: 'limit', value: 12, source: 'plan' });
  });

  it('unlimited is carried through, never turned into a number', () => {
    const got = work({ members: 12 }, { plan: { ...team, membersIncluded: 'unlimited', liveJobs: 'unlimited' } });
    expect(got['core.members']).toEqual({ kind: 'limit', value: 'unlimited', source: 'plan' });
    expect(got['core.jobs']).toEqual({ kind: 'limit', value: 'unlimited', source: 'plan' });
  });

  it('the default plan, with no subscription, reads its own values and says so', () => {
    const got = work({}, { subscribed: false });
    expect(got['core.members']).toEqual({ kind: 'limit', value: 10, source: 'default-plan' });
    expect(got['evidence.checks']).toEqual({ kind: 'quota', value: 500, source: 'default-plan' });
    expect(got['packs.client']).toEqual({ kind: 'off', source: 'default-plan' });
  });
});

describe('A value the plan does not hold (ADR-023 point 10)', () => {
  // SAFETY: mutation check: read a missing switch as On -> this test failed
  it('a missing switch or add-on reads Off', () => {
    const got = work({}, { plan: { ...team, features: {} } });
    for (const key of ['intake.email', 'lang.arabic', 'interviews.live'] as const) {
      expect(got[key]).toEqual({ kind: 'off', source: 'not-held' });
      expect(answerFor(got[key])).toBe('feature_not_in_plan');
    }
  });

  it('a missing limit or quota applies none, whatever is used', () => {
    const got = workspaceEntitlements({
      master: [...master, feature('platform.new', 'limit')],
      plan: team,
      subscription: null,
      now: new Date(),
    }) as Record<string, ReturnType<typeof work>[FeatureKey]>;
    expect(got['intake.cvs']).toEqual({ kind: 'quota', value: 'unlimited', source: 'not-held' });
    expect(got['platform.new']).toEqual({ kind: 'limit', value: 'unlimited', source: 'not-held' });
    for (const key of ['intake.cvs', 'platform.new']) expect(answerFor(got[key], 1_000_000)).toBe('allowed');
  });
});

describe('Authorship checks never lock anything (ADR-023 point 14)', () => {
  const authorship = feature('evidence.authorship', 'on_off');
  const off = { featureKey: 'evidence.authorship', value: { kind: 'off' as const }, endsOn: '2027-03-31' };
  const held = (features: Plan['features']) => ({ ...team, features });

  // SAFETY: mutation check: removed the evidence.authorship rule -> these cases failed
  it.each([
    ['the plan says Off', held({ 'evidence.authorship': { kind: 'off' } }), subscription],
    ['an agreed override says Off', team, { ...subscription, overrides: [off] }],
    ['the default plan holds no value', held({}), null],
  ])('is on when %s', (_name, plan, sub) => {
    const got = workspaceEntitlements({
      master: [authorship],
      plan,
      subscription: sub,
      now: new Date('2027-01-15T09:00:00Z'),
    });
    expect(got['evidence.authorship']).toEqual({ kind: 'on', source: 'always' });
  });
});

describe('Which plan a workspace reads', () => {
  // SAFETY: mutation check: returned Off for every key when no plan is marked -> this test failed
  it('with no plan marked, every key is allowed with no limit', () => {
    const got = work({}, { plan: null, subscribed: false });
    for (const { key } of master) expect(got[key as FeatureKey]).toEqual({ kind: 'on', source: 'no-default' });
  });

  // SAFETY: mutation check: read the UTC day in subscriptionRuns -> the 20:00 UTC cases failed
  it.each([
    ['a minute before Gulf midnight of its start', { startsOn: '2026-12-01' }, '2026-11-30T19:59:00Z', false],
    ['at Gulf midnight of its start', { startsOn: '2026-12-01' }, '2026-11-30T20:00:00Z', true],
    ['at 00:00 UTC of its start', { startsOn: '2026-12-01' }, '2026-12-01T00:00:00Z', true],
    ['before Gulf midnight of its end', { startsOn: '2026-12-01', endsOn: '2027-01-01' }, '2026-12-31T19:59:00Z', true],
    ['at Gulf midnight of its end', { startsOn: '2026-12-01', endsOn: '2027-01-01' }, '2026-12-31T20:00:00Z', false],
    ['at 00:00 UTC of its end', { startsOn: '2026-12-01', endsOn: '2027-01-01' }, '2027-01-01T00:00:00Z', false],
    ['with no end', { startsOn: '2026-12-01', endsOn: null }, '2030-01-01T00:00:00Z', true],
  ])('a subscription %s', (_name, days, at, runs) => {
    expect(subscriptionRuns(days, new Date(at))).toBe(runs);
  });
});

const aed400 = { amountMinor: 400, currency: 'AED' } as const;
const quotaAt = (value: number | 'unlimited') => ({ kind: 'quota', value, source: 'plan' }) as const;

describe('what locks when less is given (AIV-P5-079)', () => {
  const on = { kind: 'on', source: 'plan' } as const;
  const off = { kind: 'off', source: 'default-plan' } as const;
  it.each([
    ['a switch that turns off', on, off, true],
    ['a switch that stays on', on, on, false],
    ['one that was already off', off, off, false],
    ['one that turns on', off, on, false],
    ['a lower quota', quotaAt(500), quotaAt(50), true],
    ['the same quota', quotaAt(500), quotaAt(500), false],
    ['a higher quota', quotaAt(50), quotaAt(500), false],
    ['a number where there was no limit', quotaAt('unlimited'), quotaAt(50), true],
    ['a number where everything was granted', on, quotaAt(50), true],
    ['no limit where there was a number', quotaAt(50), quotaAt('unlimited'), false],
    // AIV-P5-081: a quota that sells overage never stops a check, whatever its number.
    ['the same quota, no longer selling overage', { ...quotaAt(500), overage: aed400 }, quotaAt(500), true],
    ['a higher quota, no longer selling overage', { ...quotaAt(500), overage: aed400 }, quotaAt(1000), true],
    ['a lower quota that sells overage', quotaAt(500), { ...quotaAt(50), overage: aed400 }, false],
  ] as const)('%s', (_name, before, after, less) => {
    expect(givesLess(before, after)).toBe(less);
  });
});

describe('whether a workspace has a feature (AIV-P5-044)', () => {
  it('counts on and a number above 0 or no limit; never off or 0', () => {
    expect(gives({ kind: 'on', source: 'add-on' })).toBe(true);
    expect(gives(quotaAt(1))).toBe(true);
    expect(gives(quotaAt('unlimited'))).toBe(true);
    expect(gives(quotaAt(0))).toBe(false);
    expect(gives({ ...quotaAt(0), overage: aed400 })).toBe(true);
    expect(gives({ kind: 'off', source: 'override' })).toBe(false);
  });
});

describe('the answer', () => {
  const limit = { kind: 'limit', value: 2, source: 'plan' } as const;

  it('reaches a limit only when the caller says how much is used', () => {
    expect(answerFor(limit)).toBe('allowed');
    expect(answerFor(limit, 1)).toBe('allowed');
    expect(answerFor(limit, 2)).toBe('quota_reached');
    expect(answerFor({ ...limit, value: 'unlimited' }, 9999)).toBe('allowed');
    expect(answerFor({ ...limit, value: 0 }, 0)).toBe('quota_reached');
  });

  it('refuses an unknown key', () => {
    expect(answerFor(undefined)).toBe('feature_not_in_plan');
  });

  // AIV-P5-081. SAFETY: mutation check: ignored `overage` in answerFor -> this test failed (quota_reached)
  it('a quota whose plan sells overage is never reached; one that sells none is', () => {
    const quota = { kind: 'quota', value: 500, source: 'plan' } as const;
    const sold = { ...quota, overage: { amountMinor: 500, currency: 'AED' } } as const;
    expect(answerFor(sold, 500)).toBe('allowed');
    expect(answerFor(sold, 9_999)).toBe('allowed');
    expect(answerFor(quota, 499)).toBe('allowed');
    expect(answerFor(quota, 500)).toBe('quota_reached');
  });

  // SAFETY: mutation check: dropped the pilot branch from entitlementsFor -> workspaceEntitlements.test.ts failed
  it('the pilot grants every key with no limit', () => {
    const got = pilotEntitlements();
    for (const key of FEATURE_KEYS) {
      expect(got[key]).toEqual({ kind: 'on', source: 'pilot' });
      expect(answerFor(got[key], 1_000_000)).toBe('allowed');
    }
  });
});
