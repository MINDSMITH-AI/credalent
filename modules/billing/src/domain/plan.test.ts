import { describe, expect, it } from 'vitest';
import { checkPlan, displayStatus, type PlanFields } from './plan.ts';

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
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
};
const codeOf = (fields: PlanFields) => {
  try {
    checkPlan(fields);
  } catch (error) {
    return (error as { code: string }).code;
  }
  return null;
};

describe('plan rules', () => {
  it('trims the text and keeps the price in minor units', () => {
    expect(checkPlan(workspace)).toMatchObject({ name: 'Starter', price: { amountMinor: 75_000, currency: 'AED' } });
    expect(checkPlan(candidate).price).toEqual({ amountMinor: 2900, currency: 'AED' });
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

  it('reads a private plan as Private, whether or not it is on sale', () => {
    expect(displayStatus({ status: 'draft', visibility: 'private' })).toBe('private');
    expect(displayStatus({ status: 'draft', visibility: 'public' })).toBe('draft');
    expect(displayStatus({ status: 'on_sale', visibility: 'public' })).toBe('on_sale');
  });
});
