import { describe, expect, it } from 'vitest';
import { checkForm, emptyForm, fieldsOf, fieldOf, formatAed, parseAed, type PlanFormValues } from './plans.ts';

// AIV-P5-027: the create form's pure rules. Synthetic plans only.
const graduates: PlanFormValues = {
  ...emptyForm('candidate'),
  name: 'Plus for graduates',
  description: 'Plus at a lower price for your first year after graduating.',
  price: '29',
};
const starter: PlanFormValues = {
  ...emptyForm('workspace'),
  name: 'Starter',
  description: 'For agencies with one or two recruiters.',
  price: '750',
  trial: '14',
  members: '3',
  liveJobs: '5',
  extraMember: '120',
};

describe('amounts in AED', () => {
  it.each([
    ['750', 75_000],
    ['1,450', 145_000],
    ['29.5', 2950],
    ['29.50', 2950],
    ['0', 0],
  ])('reads %s as %i fils', (text, minor) => {
    expect(parseAed(text)).toBe(minor);
  });

  it.each(['', 'abc', '-5', '29.999', '1.2.3', 'AED 29', '12345678'])('refuses %j', (text) => {
    expect(parseAed(text)).toBeNull();
  });

  it('prints whole amounts without decimals and others with two', () => {
    expect(formatAed({ amountMinor: 145_000, currency: 'AED' })).toBe('AED 1,450');
    expect(formatAed({ amountMinor: 2950, currency: 'AED' })).toBe('AED 29.50');
  });
});

describe('the form as the server takes it', () => {
  it('stores AED 29 as 2900 minor units, VAT included, with the candidate fields only', () => {
    expect(fieldsOf(graduates)).toMatchObject({
      audience: 'candidate',
      price: { amountMinor: 2900, currency: 'AED' },
      vat: 'included',
      endsAfterMonths: 12,
      trialDays: null,
      membersIncluded: null,
      extraMember: null,
    });
  });

  it('keeps the workspace limits and an optional extra member, and no candidate field', () => {
    expect(fieldsOf(starter)).toMatchObject({
      price: { amountMinor: 75_000, currency: 'AED' },
      trialDays: 14,
      membersIncluded: 3,
      liveJobs: 5,
      extraMember: { amountMinor: 12_000, currency: 'AED' },
      eligibility: null,
      endsAfterMonths: null,
    });
    expect(fieldsOf({ ...starter, extraMember: '' }).extraMember).toBeNull();
  });

  it('accepts a valid plan with the same rules as the server', () => {
    expect('fields' in checkForm(graduates)).toBe(true);
    expect('fields' in checkForm(starter)).toBe(true);
  });

  it.each([
    ['no name', { name: ' ' }, 'name', 'name_required'],
    ['a price that is not an amount', { price: '29 dirhams' }, 'price', 'price_invalid'],
    ['no members', { members: '' }, 'members', 'members_invalid'],
    ['members that are not a number', { members: 'ten' }, 'members', 'members_invalid'],
    ['an extra member that is not an amount', { extraMember: 'cheap' }, 'extraMember', 'extraMember_invalid'],
    [
      'both periods and no yearly price',
      { period: 'monthly_and_yearly' as const },
      'yearlyPrice',
      'yearlyPrice_invalid',
    ],
  ])('shows %s beside its field', (_name, change, field, code) => {
    const checked = checkForm({ ...starter, ...change });
    expect('errors' in checked && checked.errors).toEqual({ [field]: code });
  });

  it('refuses a candidate plan with an impossible date', () => {
    const checked = checkForm({ ...graduates, onSaleFrom: '2026-13-40' });
    expect('errors' in checked && checked.errors).toEqual({ onSaleFrom: 'onSaleFrom_invalid' });
  });

  it('names the field of a refusal, and none for one about the whole change', () => {
    expect(fieldOf('price_invalid')).toBe('price');
    expect(fieldOf('reason_required')).toBeNull();
    expect(fieldOf('not_a_draft')).toBeNull();
  });
});
