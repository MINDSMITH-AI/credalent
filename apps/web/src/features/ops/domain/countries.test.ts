import { describe, expect, it } from 'vitest';
import { checkCountry, EMPTY_VALUES, historyOf, listed, type CountryChoice, type CountryValues } from './countries.ts';

// AIV-P5-074. Synthetic operators.
const names = { ae: 'United Arab Emirates', sg: 'Singapore' };
const lists = { names, taken: new Set(['ae']), today: '2026-11-20' };
const good: CountryValues = {
  countryKey: ' SG ',
  treatment: 'standard',
  rate: '5.5',
  effectiveFrom: '2027-02-01',
  reason: ' First customer there ',
};
const errors = (over: Partial<CountryValues>, choice: CountryChoice = { kind: 'add' }) => {
  const checked = checkCountry(choice, { ...good, ...over }, lists);
  return checked.ok ? {} : checked.errors;
};
const rate = { kind: 'rate', countryKey: 'ae' } as const;

describe('checkCountry', () => {
  it('makes the request: the code in lower case, the rate in basis points, none for reverse charge', () => {
    const request = {
      countryKey: 'sg',
      treatment: 'standard',
      rateBp: 550,
      effectiveFrom: '2027-02-01',
      reason: 'First customer there',
    };
    expect(checkCountry({ kind: 'add' }, good, lists)).toEqual({ ok: true, request });
    expect(checkCountry({ kind: 'add' }, { ...good, treatment: 'reverse_charge' }, lists)).toEqual({
      ok: true,
      request: { ...request, treatment: 'reverse_charge', rateBp: null },
    });
  });

  it('marks every empty field at once', () => {
    expect(checkCountry({ kind: 'add' }, EMPTY_VALUES, lists)).toEqual({
      ok: false,
      errors: { countryKey: 'code', rate: 'rate', effectiveFrom: 'date', reason: 'reason' },
    });
  });

  it.each([
    [{ countryKey: 'S1' }, { countryKey: 'code' }],
    [{ countryKey: 'AE' }, { countryKey: 'taken' }],
    [{ countryKey: 'XX' }, { countryKey: 'unknown' }],
    [{ rate: '-1' }, { rate: 'rate' }],
    [{ rate: '5.555' }, { rate: 'rate' }],
    [{ rate: '100.01' }, { rate: 'tooHigh' }],
    [{ rate: '100' }, {}],
    [{ rate: '0' }, {}],
    [{ effectiveFrom: '2026-11-19' }, { effectiveFrom: 'past' }],
    [{ effectiveFrom: '2026-11-20' }, {}],
    [{ effectiveFrom: '2027-02-30' }, { effectiveFrom: 'date' }],
    [{ reason: 'too short' }, { reason: 'reason' }],
  ])('adding with %o says %o', (over, expected) => expect(errors(over)).toEqual(expected));

  it('a new rate starts after today, and retiring asks only for the reason', () => {
    expect(errors({ effectiveFrom: '2026-11-20' }, rate)).toEqual({ effectiveFrom: 'after' });
    expect(errors({ effectiveFrom: '2026-11-21' }, rate)).toEqual({});
    expect(errors({ ...EMPTY_VALUES, reason: good.reason }, { ...rate, kind: 'retire' })).toEqual({});
  });
});

const rule = (version: number, countryKey: 'ae' | 'sg', over = {}) => ({
  version,
  versionId: String(version),
  countryKey,
  label: names[countryKey],
  treatment: 'standard' as const,
  rateBp: 500,
  currency: 'AED',
  effectiveFrom: '2018-01-01',
  retired: false,
  publishedBy: 'an-operator-id',
  publishedAt: new Date(version * 1000),
  publisher: 'Pia Platform',
  reason: 'Synthetic reason',
  ...over,
});

it('history is newest first: a country’s first version added it, the rest are rates, a retirement is one', () => {
  const rules = [rule(4, 'sg', { retired: true }), rule(3, 'sg'), rule(2, 'ae'), rule(1, 'ae', { publisher: null })];
  expect(historyOf(rules).map((c) => [c.version, c.country, c.kind, c.who])).toEqual([
    [4, 'Singapore', 'retired', 'Pia Platform'],
    [3, 'Singapore', 'added', 'Pia Platform'],
    [2, 'United Arab Emirates', 'rate', 'Pia Platform'],
    [1, 'United Arab Emirates', 'added', null],
  ]);
});

it('only a country’s first line has actions, never a retired one, and no line carries its publisher', () => {
  const rows = listed([
    { ...rule(1, 'ae'), status: 'active' },
    { ...rule(2, 'ae'), status: 'scheduled' },
    { ...rule(4, 'sg'), status: 'retired' },
  ]);
  expect(rows.map((r) => r.changeable)).toEqual([true, false, false]);
  expect(JSON.stringify(rows)).not.toMatch(/operator-id|Pia/);
});
