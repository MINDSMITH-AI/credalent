import { describe, expect, it } from 'vitest';
import type { Feature, FeatureType } from './feature.ts';
import type { Plan } from './plan.ts';
import type { VatTreatment } from './vat.ts';
import { checkExtras, liveOverrides, type Override } from './subscriptionExtras.ts';
import { checkWorkspaceSubscription, SubscriptionError } from './workspaceSubscription.ts';

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const feature = (key: string, type: FeatureType, label = key): Feature => ({
  key,
  label,
  group: 'core',
  type,
  routes: ['/jobs'],
});
const master = [
  feature('core.members', 'limit', 'Members'),
  feature('evidence.checks', 'monthly_quota', 'Evidence checks'),
  feature('interviews.live', 'on_off_addon', 'Live interview assistant'),
  feature('lang.arabic', 'addon', 'Arabic interview guides'),
  feature('packs.client', 'on_off', 'Client shortlist page'),
];
// The ticket's Team plan: AED 1,450, 10 members, extra members AED 120, two add-ons, no client shortlist page.
const team: Plan = {
  id: '0195a000-0000-7000-8000-000000000001',
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {
    'evidence.checks': { kind: 'number', value: 500 },
    'interviews.live': { kind: 'addon', price: aed(30_000) },
    'lang.arabic': { kind: 'addon', price: aed(40_000) },
    'packs.client': { kind: 'off' },
  },
  status: 'on_sale',
  isDefault: false,
  updatedAt: '2026-11-01T00:00:00.000Z',
};
const uae: VatTreatment = {
  countryKey: 'ae',
  label: 'United Arab Emirates',
  treatment: 'standard',
  rateBp: 500,
  currency: 'AED',
  effectiveFrom: '2018-01-01',
  retired: false,
  version: 1,
  versionId: '0195a000-0000-7000-8000-0000000000aa',
};
const agreed: Override = { featureKey: 'packs.client', value: { kind: 'on' }, endsOn: '2027-03-01' };
const check = (over: { addOns?: string[]; overrides?: Override[] }) =>
  checkExtras({ addOns: [], overrides: [], startsOn: '2026-12-01', ...over }, team, master);
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof SubscriptionError) return [error.code, error.featureKey];
    throw error;
  }
  return null;
};

const invoice = (period: 'monthly' | 'yearly', plan = team) =>
  checkWorkspaceSubscription(
    {
      workspaceId: '0195a000-0000-7000-8000-0000000000bb',
      planId: plan.id,
      members: 12,
      period,
      startsOn: '2026-12-01',
      payment: 'invoice',
      addOns: ['interviews.live'],
      overrides: [],
      reason: 'Pilot agreement',
    },
    plan,
    [uae],
    '2026-11-29',
    master,
    'ae',
  ).invoice;

describe('the next invoice with add-ons (AIV-P5-041)', () => {
  it('adds the plan, two extra members and the add-on: AED 1,990 before VAT, AED 2,089.50 with it', () => {
    const made = invoice('monthly');
    expect(made.addOns).toEqual([{ key: 'interviews.live', label: 'Live interview assistant', amount: aed(30_000) }]);
    expect(made.net).toEqual(aed(199_000));
    expect(made.vat).toEqual(aed(9_950));
    expect(made.total).toEqual(aed(208_950));
  });

  it('bills an add-on twelve months on a yearly subscription', () => {
    const both: Plan = { ...team, period: 'monthly_and_yearly', yearlyPrice: aed(1_450_000) };
    expect(invoice('yearly', both).addOns[0]?.amount).toEqual(aed(360_000));
  });
});

describe('what cannot be added or agreed', () => {
  it.each([
    ['a switch the plan keeps Off', 'packs.client'],
    ['a number', 'evidence.checks'],
    ['a key outside the master', 'made.up'],
  ])('refuses %s as an add-on', (_name, key) => {
    expect(refusal(() => check({ addOns: [key] }))).toEqual(['addon_not_offered', key]);
  });

  it.each([
    ['no end date', { endsOn: '' }, 'override_ends_on_required'],
    ['an end before the start', { endsOn: '2026-11-30' }, 'override_ends_on_invalid'],
    ['a day that is not real', { endsOn: '2027-02-30' }, 'override_ends_on_invalid'],
    ['a number for a switch', { value: { kind: 'number' as const, value: 1 } }, 'override_value_invalid'],
  ])('refuses %s', (_name, over, code) => {
    expect(refusal(() => check({ overrides: [{ ...agreed, ...over }] }))).toEqual([code, 'packs.client']);
  });

  it.each([
    ['core.members', 0],
    ['core.members', 10_001],
    ['evidence.checks', -1],
    ['evidence.checks', 1.5],
  ])('refuses %s agreed as %d', (featureKey, value) => {
    const override: Override = { ...agreed, featureKey, value: { kind: 'number', value } };
    expect(refusal(() => check({ overrides: [override] }))).toEqual(['override_value_invalid', featureKey]);
  });

  it('refuses a feature agreed twice, or also taken as an add-on', () => {
    expect(refusal(() => check({ overrides: [agreed, agreed] }))).toEqual(['override_conflict', 'packs.client']);
    const live: Override = { ...agreed, featureKey: 'lang.arabic' };
    expect(refusal(() => check({ addOns: ['lang.arabic'], overrides: [live] }))).toEqual([
      'override_conflict',
      'lang.arabic',
    ]);
  });
});

describe('the plan value comes back when an override ends', () => {
  const members: Override = { featureKey: 'core.members', value: { kind: 'number', value: 12 }, endsOn: '2027-03-31' };
  const at = (iso: string) => liveOverrides([members], new Date(iso));

  // SAFETY: mutation check: made liveOverrides return every override -> this test failed (the ended one was still live)
  // SAFETY: mutation check: read the UTC day in liveOverrides -> this test failed (live at 20:00 UTC)
  it('is on through 31 March and gone from Gulf midnight, with no job run', () => {
    expect(at('2027-03-31T19:59:00Z')).toEqual([members]);
    expect(at('2027-03-31T20:00:00Z')).toEqual([]);
    expect(at('2027-04-01T00:00:00Z')).toEqual([]);
  });
});
