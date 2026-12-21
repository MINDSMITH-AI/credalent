import { describe, expect, it } from 'vitest';
import {
  changedFactFields,
  givenFacts,
  nextSources,
  NO_PRACTICAL_FACTS,
  practicalFactsSchema,
  salaryAgainstBand,
  salarySchema,
} from './practicalFacts.ts';

// AIV-P2-163: every limit on an application's practical facts, each refused with the i18n key naming the field, and the
// salary against the job's band. Synthetic values only.
const SARA = {
  salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
  negotiable: false,
  noticeDays: 30,
  rightToWork: 'yes',
  location: ' Dubai ',
  canWorkFromJobLocation: true,
  shifts: ['weekend', 'day', 'day'],
};
const refusal = (input: unknown) => {
  const result = practicalFactsSchema.safeParse(input);
  return result.success ? null : result.error.issues.map((i) => i.message);
};

describe('practicalFactsSchema', () => {
  it('takes Sara’s facts, trimmed, shifts once each in order, and every field not given', () => {
    expect(practicalFactsSchema.parse(SARA)).toEqual({ ...SARA, location: 'Dubai', shifts: ['day', 'weekend'] });
    expect(practicalFactsSchema.parse({ ...NO_PRACTICAL_FACTS, location: '  ' })).toEqual(NO_PRACTICAL_FACTS);
  });

  it('a notice period of 0 days ("Available now") and 180 days are valid; 200, -1 and 1.5 are not', () => {
    expect(refusal({ ...SARA, noticeDays: 0 })).toBeNull();
    expect(refusal({ ...SARA, noticeDays: 180 })).toBeNull();
    for (const noticeDays of [200, -1, 1.5])
      expect(refusal({ ...SARA, noticeDays })).toEqual(['applicationFacts.notice.range']);
  });

  it.each([
    [{ minMinor: 4_500_000, maxMinor: 3_500_000, currency: 'AED' }, 'applicationFacts.salary.range'],
    [{ minMinor: 3_500_000, maxMinor: 4_500_000, currency: 'EUR' }, 'applicationFacts.salary.currency'],
    [{ minMinor: 3_500_000.5, maxMinor: 4_500_000, currency: 'AED' }, 'applicationFacts.salary.amount'],
    [{ minMinor: 0, maxMinor: 4_500_000, currency: 'SAR' }, 'applicationFacts.salary.amount'],
    [{ minMinor: 3_500_000, maxMinor: 2_147_483_648, currency: 'AED' }, 'applicationFacts.salary.amount'],
  ])('refuses the salary %o with %s', (salary, message) => {
    expect(refusal({ ...SARA, salary })).toEqual([message]);
    expect(salarySchema.safeParse(salary).error?.issues.map((i) => i.message)).toEqual([message]);
  });

  it('refuses right to work "citizen", a location over 80 characters and an unknown shift', () => {
    expect(refusal({ ...SARA, rightToWork: 'citizen' })).toEqual(['applicationFacts.rightToWork.invalid']);
    expect(refusal({ ...SARA, location: 'x'.repeat(81) })).toEqual(['applicationFacts.location.max']);
    expect(refusal({ ...SARA, shifts: ['split'] })).toEqual(['applicationFacts.shifts.invalid']);
  });

  it('takes no other field: no nationality, visa type or any other trait', () => {
    expect(refusal({ ...SARA, nationality: 'x' })).not.toBeNull();
  });

  it('never repeats the refused value in its error', () => {
    const result = practicalFactsSchema.safeParse({
      ...SARA,
      location: `Dubai${'x'.repeat(80)}`,
      rightToWork: 'citizen',
    });
    expect(JSON.stringify(result.error?.issues)).not.toMatch(/Dubai|citizen/);
  });
});

describe('changedFactFields and nextSources', () => {
  const facts = practicalFactsSchema.parse(SARA);
  const by = { source: 'recruiter' as const, by: 'ayesha', at: '2026-12-20T09:00:00.000Z' };

  it('names only the fields that changed, in form order', () => {
    expect(changedFactFields(NO_PRACTICAL_FACTS, facts)).toEqual([
      'salary',
      'negotiable',
      'noticeDays',
      'rightToWork',
      'location',
      'canWorkFromJobLocation',
      'shifts',
    ]);
    expect(changedFactFields(facts, { ...facts, noticeDays: 60 })).toEqual(['noticeDays']);
    expect(changedFactFields(facts, practicalFactsSchema.parse(SARA))).toEqual([]);
  });

  it('a changed field is the saver’s, an unchanged one keeps its source, a cleared one has none', () => {
    const candidate = { source: 'candidate' as const, by: 'sara', at: '2026-12-19T09:00:00.000Z' };
    const before = { noticeDays: candidate, location: candidate };
    const after = { ...NO_PRACTICAL_FACTS, noticeDays: 30, rightToWork: 'yes' as const };
    expect(nextSources(before, after, ['noticeDays', 'rightToWork', 'location'], by)).toEqual({
      noticeDays: by,
      rightToWork: by,
    });
    expect(nextSources(before, { ...after, location: 'Dubai' }, ['rightToWork'], by)).toEqual({
      ...before,
      rightToWork: by,
    });
    expect(nextSources({ shifts: candidate }, NO_PRACTICAL_FACTS, ['shifts'], by)).toEqual({});
  });
});

describe('salaryAgainstBand', () => {
  // The job's band in the Background: AED 30,000 to 45,000 a month.
  const band = { minMinor: 3_000_000, maxMinor: 4_500_000, currency: 'AED', period: 'month' as const };
  const view = (minMinor: number, maxMinor: number, currency: 'AED' | 'SAR', negotiable: boolean | null) =>
    salaryAgainstBand({ salary: { minMinor, maxMinor, currency }, negotiable }, band);

  it.each([
    ['AED 35,000 to 40,000, not negotiable', view(3_500_000, 4_000_000, 'AED', false), 'within'],
    ['AED 48,000 to 52,000, negotiable', view(4_800_000, 5_200_000, 'AED', true), 'above_negotiable'],
    ['AED 48,000 to 52,000, not negotiable', view(4_800_000, 5_200_000, 'AED', false), 'above'],
    ['AED 48,000 to 52,000, negotiable not given', view(4_800_000, 5_200_000, 'AED', null), 'above'],
    ['SAR 40,000 to 45,000, negotiable', view(4_000_000, 4_500_000, 'SAR', true), 'not_comparable'],
  ])('Scenario Outline: %s reads %s', (_, got, expected) => {
    expect(got).toBe(expected);
  });

  it('not given: no facts, or no salary', () => {
    expect(salaryAgainstBand(null, band)).toBe('not_given');
    expect(salaryAgainstBand(NO_PRACTICAL_FACTS, band)).toBe('not_given');
  });

  it('a minimum equal to the band’s maximum is within; one minor unit more is above', () => {
    expect(view(4_500_000, 4_500_000, 'AED', false)).toBe('within');
    expect(view(4_500_001, 4_600_000, 'AED', false)).toBe('above');
  });

  it('a yearly band is compared at one twelfth, in integers', () => {
    const yearly = { ...band, maxMinor: 54_000_000, period: 'year' };
    const at = (minMinor: number) =>
      salaryAgainstBand({ salary: { minMinor, maxMinor: minMinor, currency: 'AED' }, negotiable: false }, yearly);
    expect(at(4_500_000)).toBe('within');
    expect(at(4_500_001)).toBe('above');
    // 1,000.01 a month against 12,000.11 a year: a twelfth (1,000.0091…) is below, which rounding would hide.
    const odd = { ...band, maxMinor: 1_200_011, period: 'year' };
    expect(
      salaryAgainstBand({ salary: { minMinor: 100_001, maxMinor: 100_001, currency: 'AED' }, negotiable: false }, odd),
    ).toBe('above');
    expect(
      salaryAgainstBand({ salary: { minMinor: 100_000, maxMinor: 100_001, currency: 'AED' }, negotiable: false }, odd),
    ).toBe('within');
  });

  it('no period, an hourly or daily band is not comparable; a huge band does not overflow', () => {
    const salary = {
      salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' as const },
      negotiable: false,
    };
    expect(salaryAgainstBand(salary, { maxMinor: 4_500_000, currency: 'AED' })).toBe('not_comparable');
    for (const period of ['hour', 'day']) expect(salaryAgainstBand(salary, { ...band, period })).toBe('not_comparable');
    expect(salaryAgainstBand(salary, { ...band, maxMinor: Number.MAX_SAFE_INTEGER })).toBe('within');
  });

  // AIV-P2-165: a job with no band is not "Not comparable", which means a band in another currency or period.
  // SAFETY: mutation check: dropped the `!band` branch -> this test failed ('not_comparable' for both)
  it('a job with no band reads no band; a salary not given still reads not given', () => {
    const salary = {
      salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' as const },
      negotiable: false,
    };
    expect(salaryAgainstBand(salary, null)).toBe('no_band');
    expect(salaryAgainstBand(salary, undefined)).toBe('no_band');
    expect(salaryAgainstBand(null, null)).toBe('not_given');
  });
});

describe('givenFacts', () => {
  it('lays only what the candidate gave over what is recorded: an empty field never clears a value', () => {
    const recorded = { ...NO_PRACTICAL_FACTS, noticeDays: 30, shifts: ['day' as const] };
    expect(givenFacts(recorded, { ...NO_PRACTICAL_FACTS, location: 'Dubai' })).toEqual({
      ...recorded,
      location: 'Dubai',
    });
    expect(givenFacts(recorded, { ...NO_PRACTICAL_FACTS, noticeDays: 0, shifts: ['night'] })).toEqual({
      ...recorded,
      noticeDays: 0,
      shifts: ['night'],
    });
    expect(givenFacts(recorded, NO_PRACTICAL_FACTS)).toEqual(recorded);
  });
});
