import { expect, it } from 'vitest';
import type { Plan } from './plan.ts';
import { gulfDay, plusNetMinor, salesSteps } from './sales.ts';
import type { VatTreatment } from './vat.ts';

// AIV-P2-222: what a company pays a month, from its terms. Synthetic plans.
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const plan = (id: string, price: number, addOn: boolean) =>
  ({
    id,
    name: id,
    pricing: 'list',
    period: 'monthly_and_yearly',
    price: aed(price),
    yearlyPrice: aed(price * 10),
    membersIncluded: 3,
    extraMember: aed(10_000),
    features: addOn ? { 'lang.arabic': { kind: 'addon', price: aed(20_000) } } : {},
  }) as unknown as Plan;
const plans: Record<string, Plan> = { team: plan('team', 145_000, true), business: plan('business', 395_000, false) };
const planOf = (id: string) => plans[id] as Plan;
const start = { planId: 'team', members: 5, startsOn: '2026-10-01', period: 'monthly' as const, vatRateBp: 500 };

it('counts the plan, extra members and add-ons before VAT, and a new step on the day a change starts', () => {
  const change = { planId: 'business', members: 3, effectiveOn: '2026-12-01', requestedAt: new Date(0) };
  expect(
    salesSteps(start, [change] as unknown as Parameters<typeof salesSteps>[1], ['lang.arabic'], planOf, []),
  ).toEqual([
    { from: '2026-10-01', planId: 'team', planName: 'team', netMinor: 185_000, planMinor: 145_000 },
    { from: '2026-12-01', planId: 'business', planName: 'business', netMinor: 395_000, planMinor: 395_000 },
  ]);
});

it('counts a twelfth of a yearly price a month', () => {
  expect(salesSteps({ ...start, members: 3, period: 'yearly' }, [], [], planOf, [])[0]?.netMinor).toBe(120_833);
});

const rule = (rateBp: number, effectiveFrom: string, version: number) =>
  ({ countryKey: 'ae', treatment: 'standard', rateBp, effectiveFrom, retired: false, version }) as VatTreatment;

it('takes the VAT in force that day out of the Plus price (AIV-P2-228)', () => {
  const rules = [rule(500, '2018-01-01', 1), rule(1000, '2027-01-01', 2)];
  expect(plusNetMinor(rules, '2026-12-31')).toBe(4667);
  expect(plusNetMinor(rules, '2027-01-01')).toBe(4455);
  expect(() => plusNetMinor([], '2026-12-31')).toThrow('vat_missing');
});

it('starts the Gulf day at 20:00 UTC', () => {
  expect(gulfDay(new Date('2026-12-17T19:59:59.999Z'))).toBe('2026-12-17');
  expect(gulfDay(new Date('2026-12-17T20:00:00.000Z'))).toBe('2026-12-18');
});
