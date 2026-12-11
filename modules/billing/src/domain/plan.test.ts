import { describe, expect, it } from 'vitest';
import type { Feature } from './feature.ts';
import { checkPlan, displayStatus, type PlanFeatures, type PlanFields } from './plan.ts';

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const master: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  { key: 'core.jobs', label: 'Live jobs', group: 'core', type: 'limit', routes: ['/jobs'] },
  {
    key: 'evidence.checks',
    label: 'Evidence checks',
    group: 'evidence',
    type: 'monthly_quota',
    routes: ['/jobs/:id/evidence'],
  },
  {
    key: 'interviews.live',
    label: 'Live interview assistant',
    group: 'interviews',
    type: 'on_off_addon',
    routes: ['/interviews/:id/live'],
  },
  {
    key: 'packs.client',
    label: 'Client shortlist page',
    group: 'branding',
    type: 'on_off',
    routes: ['/packs/:id/send'],
  },
];
const features: PlanFeatures = {
  'evidence.checks': { kind: 'number', value: 500 },
  'interviews.live': { kind: 'addon', price: aed(30_000) },
  'packs.client': { kind: 'off' },
};
const workspace: PlanFields = {
  audience: 'workspace',
  name: ' Starter ',
  description: ' For agencies with one or two recruiters. ',
  price: aed(75_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 3,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features,
};
const candidate: PlanFields = {
  ...workspace,
  audience: 'candidate',
  name: 'Plus for graduates',
  price: aed(2900),
  vat: 'included',
  trialDays: null,
  membersIncluded: null,
  liveJobs: null,
  extraMember: null,
  eligibility: 'verified_university_email',
  endsAfterMonths: 12,
  onSaleFrom: '2026-12-01',
  features: {},
};
const codeOf = (fields: PlanFields) => {
  try {
    checkPlan(fields, master);
  } catch (error) {
    return (error as { code: string }).code;
  }
  return null;
};
const featureCodeOf = (key: string, value: unknown) => {
  try {
    checkPlan({ ...workspace, features: { ...features, [key]: value as never } }, master);
  } catch (error) {
    const { code, featureKey } = error as { code: string; featureKey?: string };
    return { code, featureKey };
  }
  return null;
};

describe('plan rules', () => {
  it('trims the text and keeps the price in minor units', () => {
    expect(checkPlan(workspace, master)).toMatchObject({
      name: 'Starter',
      price: { amountMinor: 75_000, currency: 'AED' },
    });
    expect(checkPlan(candidate, master).price).toEqual({ amountMinor: 2900, currency: 'AED' });
  });

  it.each([
    ['a name', { name: '  ' }, 'name_required'],
    ['a description', { description: '' }, 'description_required'],
    ['a price in fractions of a fils', { price: aed(10.5) }, 'price_invalid'],
    ['a negative price', { price: aed(-1) }, 'price_invalid'],
    ['another currency', { price: { amountMinor: 100, currency: 'SAR' as never } }, 'price_invalid'],
    ['an audience', { audience: 'team' as never }, 'audience_invalid'],
    ['a candidate period on a workspace plan', { period: 'three_months_once' as const }, 'period_invalid'],
    ['both periods without a yearly price', { period: 'monthly_and_yearly' as const }, 'yearlyPrice_invalid'],
    ['a yearly price on a monthly plan', { yearlyPrice: aed(1) }, 'yearlyPrice_invalid'],
    ['a trial of 10 days', { trialDays: 10 }, 'trial_invalid'],
    ['no members', { membersIncluded: 0 }, 'members_invalid'],
    ['no live jobs', { liveJobs: null }, 'liveJobs_invalid'],
    ['a candidate field on a workspace plan', { eligibility: 'anyone' as const }, 'eligibility_invalid'],
    ['a visibility', { visibility: 'hidden' as never }, 'visibility_invalid'],
  ])('refuses %s', (_name, change, code) => {
    expect(codeOf({ ...workspace, ...change })).toBe(code);
  });

  it.each([
    ['VAT excluded', { vat: 'excluded' as const }, 'vat_invalid'],
    ['a trial', { trialDays: 7 }, 'trial_invalid'],
    ['members', { membersIncluded: 3 }, 'members_invalid'],
    ['no one who can buy it', { eligibility: null }, 'eligibility_invalid'],
    ['an end of 0 months', { endsAfterMonths: 0 }, 'endsAfter_invalid'],
    ['an impossible date', { onSaleFrom: '2026-13-40' }, 'onSaleFrom_invalid'],
  ])('refuses a candidate plan with %s', (_name, change, code) => {
    expect(codeOf({ ...candidate, ...change })).toBe(code);
  });

  it('accepts both periods with a yearly price, and a plan that never ends', () => {
    expect(codeOf({ ...workspace, period: 'monthly_and_yearly', yearlyPrice: aed(750_000) })).toBeNull();
    expect(codeOf({ ...candidate, endsAfterMonths: null, onSaleFrom: null })).toBeNull();
  });

  // SAFETY: mutation check: removed the unknown-key loop in checkFeatures -> the "not in the master" and "own Members" rows failed
  it.each([
    ['a number for evidence.checks as On', 'evidence.checks', { kind: 'on' }, 'feature_not_a_number'],
    ['a fraction for evidence.checks', 'evidence.checks', { kind: 'number', value: 1.5 }, 'feature_not_a_number'],
    ['a negative number for evidence.checks', 'evidence.checks', { kind: 'number', value: -1 }, 'feature_negative'],
    [
      'too large a number for evidence.checks',
      'evidence.checks',
      { kind: 'number', value: 1_000_001 },
      'feature_too_large',
    ],
    ['a number for a switch', 'packs.client', { kind: 'number', value: 25 }, 'feature_choice'],
    [
      'an add-on for a switch that cannot be sold apart',
      'packs.client',
      { kind: 'addon', price: aed(1) },
      'feature_choice',
    ],
    ['an add-on without a valid price', 'interviews.live', { kind: 'addon', price: aed(-5) }, 'feature_addon_price'],
    ['an add-on priced 0, which is On', 'interviews.live', { kind: 'addon', price: aed(0) }, 'feature_addon_price'],
    [
      'a number for a switch that can be an add-on',
      'interviews.live',
      { kind: 'number', value: 3 },
      'feature_choice_addon',
    ],
    ['a feature that is not in the master', 'unknown.key', { kind: 'on' }, 'feature_unknown'],
    ["the plan row's own Members as a feature", 'core.members', { kind: 'number', value: 3 }, 'feature_unknown'],
  ])('refuses %s', (_name, key, value, code) => {
    expect(featureCodeOf(key, value)).toEqual({ code, featureKey: key });
  });

  it('refuses a plan that leaves a feature of the master out, and a candidate plan with features', () => {
    const { 'packs.client': _left, ...rest } = features;
    expect(codeOf({ ...workspace, features: rest })).toBe('feature_missing');
    expect(codeOf({ ...candidate, features })).toBe('feature_unknown');
  });

  it('accepts Off, On and an add-on with its price for a switch that can be sold apart, and 0 for a quota', () => {
    expect(featureCodeOf('interviews.live', { kind: 'on' })).toBeNull();
    expect(featureCodeOf('interviews.live', { kind: 'off' })).toBeNull();
    expect(featureCodeOf('evidence.checks', { kind: 'number', value: 0 })).toBeNull();
  });

  it('reads a private plan as Private, whether or not it is on sale', () => {
    expect(displayStatus({ status: 'draft', visibility: 'private' })).toBe('private');
    expect(displayStatus({ status: 'draft', visibility: 'public' })).toBe('draft');
    expect(displayStatus({ status: 'on_sale', visibility: 'public' })).toBe('on_sale');
  });
});
