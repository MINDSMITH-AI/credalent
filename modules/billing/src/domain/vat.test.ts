import { describe, expect, it } from 'vitest';
import { checkRule, latestOf, treatmentOn, VatError, type VatRule } from './vat.ts';

const TODAY = '2026-12-11';
const ae: VatRule = {
  countryKey: 'ae',
  label: 'United Arab Emirates',
  treatment: 'standard',
  rateBp: 500,
  currency: 'AED',
  effectiveFrom: '2026-12-11',
  retired: false,
};
const codeOf = (rule: VatRule) => {
  try {
    checkRule(rule, TODAY);
    return null;
  } catch (error) {
    return (error as VatError).code;
  }
};

describe('checkRule (AIV-P5-074)', () => {
  it('accepts the UAE rule and a rate-less reverse charge, and trims the label', () => {
    expect(checkRule({ ...ae, label: ' United Arab Emirates ' }, TODAY)).toEqual(ae);
    expect(codeOf({ ...ae, treatment: 'reverse_charge', rateBp: null })).toBeNull();
  });

  it.each([
    ['key "uae"', { countryKey: 'uae' }, 'key_invalid'],
    ['key "AE"', { countryKey: 'AE' }, 'key_invalid'],
    ['rate 10001', { rateBp: 10_001 }, 'rate_invalid'],
    ['rate -1', { rateBp: -1 }, 'rate_invalid'],
    ['rate 4.5', { rateBp: 4.5 }, 'rate_invalid'],
    ['standard with no rate', { rateBp: null }, 'rate_invalid'],
    ['reverse charge with a rate', { treatment: 'reverse_charge' as const }, 'rate_invalid'],
    ['currency "AEDX"', { currency: 'AEDX' }, 'currency_invalid'],
    ['currency "aed"', { currency: 'aed' }, 'currency_invalid'],
    ['empty label', { label: '  ' }, 'label_required'],
    ['date before today', { effectiveFrom: '2026-12-10' }, 'date_in_past'],
    ['date "11/12/2026"', { effectiveFrom: '11/12/2026' }, 'date_invalid'],
    ['date "2026-13-40"', { effectiveFrom: '2026-13-40' }, 'date_invalid'],
    ['date "2026-02-30"', { effectiveFrom: '2026-02-30' }, 'date_invalid'],
    ['date "2027-2-30"', { effectiveFrom: '2027-02-30' }, 'date_invalid'],
  ])('refuses %s', (_name, change, code) => {
    expect(codeOf({ ...ae, ...change })).toBe(code);
  });
});

describe('treatmentOn', () => {
  const rules = [
    { ...ae, effectiveFrom: '2018-01-01', version: 1 },
    { ...ae, rateBp: 600, effectiveFrom: '2027-01-01', version: 2 },
    { ...ae, countryKey: 'qa', label: 'Qatar', effectiveFrom: '2026-01-01', version: 3 },
  ];

  it('picks the newest rule already started, and none before the first', () => {
    expect(treatmentOn(rules, 'ae', '2026-12-31')?.rateBp).toBe(500);
    expect(treatmentOn(rules, 'ae', '2027-01-01')?.rateBp).toBe(600);
    expect(treatmentOn(rules, 'ae', '2017-12-31')).toBeNull();
    expect(treatmentOn(rules, 'sa', '2027-01-01')).toBeNull();
  });

  it('lets a retirement on the same day outrank the rule it copies, by version', () => {
    const retired = [...rules, { ...ae, rateBp: 600, effectiveFrom: '2027-01-01', retired: true, version: 4 }];
    expect(treatmentOn(retired, 'ae', '2027-01-01')?.retired).toBe(true);
    expect(latestOf(retired, 'ae')?.version).toBe(4);
    expect(latestOf(retired, 'qa')?.retired).toBe(false);
  });

  it('keeps a retirement over a rate that was scheduled for later', () => {
    const scheduled = [...rules, { ...ae, rateBp: 600, effectiveFrom: '2026-12-11', retired: true, version: 5 }];
    expect(treatmentOn(scheduled, 'ae', '2026-12-11')?.retired).toBe(true);
    expect(treatmentOn(scheduled, 'ae', '2027-06-01')?.retired).toBe(true);
    expect(treatmentOn(scheduled, 'ae', '2026-12-10')?.retired).toBe(false);
  });
});
