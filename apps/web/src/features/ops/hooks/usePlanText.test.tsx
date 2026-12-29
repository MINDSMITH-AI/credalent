// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PlanFields, PlanText } from '../domain/plans.ts';
import { usePlanText } from './usePlanText.ts';

// AIV-P5-027: how a plan reads to a person: amounts from @credalent/i18n (which puts a no-break space after "AED"),
// wording from the catalogue. Synthetic plans only.
let wrapper: (props: { children: ReactNode }) => ReactNode;
beforeAll(async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  wrapper = ({ children }) => <IntlProvider {...intl}>{children}</IntlProvider>;
});
const text = (): PlanText => renderHook(() => usePlanText(), { wrapper }).result.current;
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

const team: PlanFields = {
  audience: 'workspace',
  name: 'Team',
  description: 'For agencies.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: aed(1_450_000),
  period: 'monthly_and_yearly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 20,
  extraMember: null,
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {
    'evidence.checks': { kind: 'number', value: 500 },
    'brand.workspace': { kind: 'on' },
    'packs.client': { kind: 'off' },
  },
};
const graduates: PlanFields = {
  ...team,
  audience: 'candidate',
  price: aed(2950),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'included',
  trialDays: null,
  membersIncluded: null,
  liveJobs: null,
  eligibility: 'verified_university_email',
  endsAfterMonths: 12,
  features: {},
};

describe('plan text', () => {
  it('prints the amount apart from the rest, whole amounts without decimals and others with two', () => {
    expect(text().price(team)).toEqual({
      amount: 'AED\u00a01,450',
      rest: 'a month, or AED\u00a014,500 a year, before VAT',
    });
    expect(text().price(graduates)).toEqual({ amount: 'AED\u00a029.50', rest: 'a month, VAT included' });
  });

  it('prints the other periods', () => {
    expect(text().price({ ...team, period: 'yearly', yearlyPrice: null }).rest).toBe('a year, before VAT');
    expect(text().price({ ...graduates, period: 'three_months_once' }).rest).toBe('for 3 months, VAT included');
  });

  it('lists the limits of a workspace plan, with the trial only when there is one', () => {
    expect(text().includes(team)).toBe(
      '10 members · 20 live jobs · 2 features · 500 evidence checks a month. Above it, new checks wait · 14-day free trial',
    );
    expect(text().includes({ ...team, trialDays: 0, membersIncluded: 1, features: {} })).toBe(
      '1 member · 20 live jobs',
    );
    // Last in the line, the sentence keeps its full stop.
    expect(text().includes({ ...team, trialDays: 0 })).toMatch(/new checks wait\.$/);
    expect(text().includes({ ...team, trialDays: 0, features: { 'brand.workspace': { kind: 'on' } } })).toBe(
      '10 members · 20 live jobs · 1 feature',
    );
  });

  it("gives a candidate plan the artboard's terms", () => {
    expect(text().includes(graduates)).toBe('Needs a verified university email. Normal Plus price after 12 months.');
    expect(text().includes({ ...graduates, endsAfterMonths: null, eligibility: 'anyone' })).toBe('Anyone can buy it.');
  });
});

describe('plans without a list price or a limit (AIV-P5-076)', () => {
  const trial: PlanFields = {
    ...team,
    pricing: 'free_trial',
    price: null,
    yearlyPrice: null,
    period: null,
    membersIncluded: 3,
    liveJobs: 2,
    features: {},
  };
  const agreed: PlanFields = {
    ...trial,
    pricing: 'by_agreement',
    period: 'yearly',
    trialDays: 0,
    membersIncluded: 'unlimited',
    liveJobs: 'unlimited',
  };

  it('reads "Free" over the days, and "By agreement" over "invoiced yearly"', () => {
    expect(text().price(trial)).toEqual({ amount: 'Free', rest: '14 days', card: 'Free for 14 days' });
    expect(text().price(agreed)).toEqual({
      amount: 'By agreement',
      rest: 'invoiced yearly',
      card: 'By agreement, invoiced yearly',
    });
  });

  it('includes "Any number of members" and "unlimited jobs", and no trial suffix on a free plan', () => {
    expect(text().includes(trial)).toBe('3 members · 2 live jobs');
    expect(text().includes(agreed)).toBe('Any number of members · unlimited jobs');
    expect(text().includes({ ...team, liveJobs: 'unlimited', trialDays: 0, features: {} })).toBe(
      '10 members · unlimited jobs',
    );
  });
});
