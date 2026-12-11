import { describe, expect, it } from 'vitest';
import type { Plan } from './plan.ts';
import type { VatTreatment } from './vat.ts';
import {
  checkComplimentary,
  checkWorkspaceSubscription,
  plusEndsAt,
  SubscriptionError,
  type WorkspaceSubscriptionFields,
} from './workspaceSubscription.ts';

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

// The synthetic Team plan of the artboards: AED 1,450 a month before VAT, 10 members, extra members AED 120.
const team: Plan = {
  id: '0195a000-0000-7000-8000-000000000001',
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team',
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
  features: {},
  status: 'on_sale',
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

const fields: WorkspaceSubscriptionFields = {
  workspaceId: '0195a000-0000-7000-8000-0000000000bb',
  planId: team.id,
  members: 10,
  period: 'monthly',
  startsOn: '2026-12-01',
  payment: 'invoice',
};
const TODAY = '2026-11-29';
const check = (over: Partial<WorkspaceSubscriptionFields> = {}, plan: Plan = team, rules = [uae]) =>
  checkWorkspaceSubscription({ ...fields, ...over }, plan, rules, TODAY);
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof SubscriptionError) return error.code;
    throw error;
  }
  return null;
};

describe('the first invoice (AIV-P5-028)', () => {
  it('Team, monthly, 10 members: AED 1,450.00, VAT at 5% AED 72.50, total AED 1,522.50, due 30 days after the start', () => {
    const { invoice } = check();
    expect(invoice.base).toEqual(aed(145_000));
    expect(invoice.extra).toBeNull();
    expect(invoice.vatRateBp).toBe(500);
    expect(invoice.vat).toEqual(aed(7_250));
    expect(invoice.total).toEqual(aed(152_250));
    expect(invoice.dueOn).toBe('2026-12-31');
  });

  it('prices members above the limit from the plan’s extra member price, never from a number in the request', () => {
    const { invoice } = check({ members: 12 });
    expect(invoice.extra).toEqual({ count: 2, amount: aed(24_000) });
    expect(invoice.net).toEqual(aed(169_000));
    expect(invoice.vat).toEqual(aed(8_450));
    expect(invoice.total).toEqual(aed(177_450));
  });

  it('refuses members above the limit when the plan has no extra member price', () => {
    expect(refusal(() => check({ members: 11 }, { ...team, extraMember: null }))).toBe('members_invalid');
  });

  it('rounds VAT half up in whole fils', () => {
    // 5% of AED 0.10 is half a fil: it rounds up to 1 fil.
    expect(check({}, { ...team, price: aed(10), membersIncluded: 10 }).invoice.vat).toEqual(aed(1));
    expect(check({}, { ...team, price: aed(9) }).invoice.vat).toEqual(aed(0));
  });

  it('takes the VAT out of a price that includes it', () => {
    const { invoice } = check({}, { ...team, vat: 'included', price: aed(105_000) });
    expect(invoice.net).toEqual(aed(100_000));
    expect(invoice.vat).toEqual(aed(5_000));
    expect(invoice.total).toEqual(aed(105_000));
  });

  it('reads the yearly price of a monthly and yearly plan, and refuses a period the plan is not sold for', () => {
    const both: Plan = { ...team, period: 'monthly_and_yearly', yearlyPrice: aed(1_450_000) };
    expect(check({ period: 'yearly' }, both).invoice.base).toEqual(aed(1_450_000));
    expect(refusal(() => check({ period: 'yearly' }))).toBe('period_invalid');
  });

  it('bills an extra member twelve months on a yearly subscription', () => {
    const both: Plan = { ...team, period: 'monthly_and_yearly', yearlyPrice: aed(1_450_000) };
    expect(check({ period: 'yearly', members: 11 }, both).invoice.extra).toEqual({ count: 1, amount: aed(144_000) });
  });
});

describe('what an operator cannot start', () => {
  it.each([
    ['a draft plan', {}, { ...team, status: 'draft' as const }, [uae], 'plan_not_on_sale'],
    ['a candidate plan', {}, { ...team, audience: 'candidate' as const }, [uae], 'plan_not_on_sale'],
    ['no members', { members: 0 }, team, [uae], 'members_invalid'],
    ['half a member', { members: 1.5 }, team, [uae], 'members_invalid'],
    ['a start in the past', { startsOn: '2026-11-28' }, team, [uae], 'starts_on_invalid'],
    ['a day that is not real', { startsOn: '2026-02-30' }, team, [uae], 'starts_on_invalid'],
    ['a card on file', { payment: 'card' as 'invoice' }, team, [uae], 'payment_invalid'],
    ['no UAE rule', {}, team, [], 'vat_missing'],
    ['a retired UAE rule', {}, team, [{ ...uae, retired: true }], 'vat_missing'],
    [
      'a reverse-charge rule',
      {},
      team,
      [{ ...uae, treatment: 'reverse_charge' as const, rateBp: null }],
      'vat_missing',
    ],
  ])('refuses %s', (_name, over, plan, rules, code) => {
    expect(refusal(() => check(over, plan, rules))).toBe(code);
  });

  it('allows a private plan: only an operator can assign it', () => {
    expect(refusal(() => check({}, { ...team, visibility: 'private' }))).toBeNull();
  });
});

describe('a complimentary Plus', () => {
  const account = '0195a000-0000-7000-8000-0000000000cc';
  const ok = { accountId: account, endsOn: '2027-02-28', reason: ' University partnership: graduate cohort ' };

  it('keeps the trimmed reason', () => {
    expect(checkComplimentary(ok, TODAY).reason).toBe('University partnership: graduate cohort');
  });

  // SAFETY: mutation check: disabled the contact-detail check in checkComplimentary -> the email and the phone number cases failed (the reason was accepted)
  it.each([
    ['no end date', { endsOn: '' }, 'ends_on_required'],
    ['an end date that is today', { endsOn: TODAY }, 'ends_on_invalid'],
    ['an end date that is not a day', { endsOn: '2027-13-01' }, 'ends_on_invalid'],
    ['no reason', { reason: '   ' }, 'reason_required'],
    ['a short reason', { reason: 'because' }, 'reason_required'],
    ['an email address in the reason', { reason: 'Partnership with sara@example.com cohort' }, 'reason_has_contact'],
    ['a phone number in the reason', { reason: 'Call +971 50 123 4567 about the cohort' }, 'reason_has_contact'],
    ['an account id that is not an id', { accountId: 'candidate.4471@example.com' }, 'account_invalid'],
  ])('refuses %s', (_name, over, code) => {
    expect(refusal(() => checkComplimentary({ ...ok, ...over }, TODAY))).toBe(code);
  });

  it('allows a day in the reason: digits and dashes that are a date are not a phone number', () => {
    expect(
      checkComplimentary({ ...ok, reason: 'Approved by finance on 2026-12-01 for the cohort' }, TODAY).reason,
    ).toContain('2026-12-01');
  });

  it('is on through the last day: it stops at the start of the next', () => {
    expect(plusEndsAt('2027-02-28').toISOString()).toBe('2027-03-01T00:00:00.000Z');
  });
});
