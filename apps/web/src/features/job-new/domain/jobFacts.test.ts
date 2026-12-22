import { describe, expect, it } from 'vitest';
import { factsFromValues, factsToValues, factErrors } from './jobFacts.ts';

describe('the job details form (AIV-P1-687)', () => {
  const facts = {
    salary: { minMinor: 3_200_000, maxMinor: 3_800_000, currency: 'SAR', period: 'month' as const },
    openings: 1,
    officeDaysPerWeek: 0,
    languages: ['English', 'Arabic'],
    interviewRounds: ['Recruiter screen', 'Final'],
    other: [{ label: 'On call', value: 'One week in six' }],
  };

  it('round-trips through the form strings, money in minor units', () => {
    expect(factsFromValues(factsToValues(facts))).toEqual(facts);
  });

  it('is null when empty and invalid for pay with no currency or a range the wrong way round', () => {
    expect(factsFromValues(factsToValues(null))).toBeNull();
    expect(factsFromValues({ salaryMin: '10' })).toBe('invalid');
    expect(factsFromValues({ salaryMin: '10', salaryMax: '5', salaryCurrency: 'SAR' })).toBe('invalid');
    expect(factsFromValues({ openings: 'two' })).toBe('invalid');
    expect(factsFromValues({ salaryMin: '10', salaryCurrency: 'ZZZ' })).toBe('invalid');
    expect(factsFromValues({ salaryMin: '10', salaryCurrency: 'sar' })).toBe('invalid');
    // No period typed: none stored.
    expect(factsFromValues({ salaryMin: '10', salaryCurrency: 'SAR' })).toEqual({
      salary: { minMinor: 1000, maxMinor: 1000, currency: 'SAR' },
    });
  });
});

describe('AIV-P1-E23: each invalid value names its field', () => {
  it.each([
    [{ salaryMin: 'abc', salaryCurrency: 'SAR' }, { salaryMin: 'amount' }],
    [{ salaryMin: '-5', salaryCurrency: 'SAR' }, { salaryMin: 'amount' }],
    [{ salaryMin: '10', salaryMax: '5', salaryCurrency: 'SAR' }, { salaryMax: 'order' }],
    [{ salaryMin: '10', salaryCurrency: '💰' }, { salaryCurrency: 'currency' }],
    [{ salaryMin: '10' }, { salaryCurrency: 'currency' }],
    [{ salaryMin: '10', salaryCurrency: 'ABC' }, { salaryCurrency: 'currency' }],
    [
      { openings: '0', officeDays: '9', otherFacts: 'no colon' },
      { openings: 'openings', officeDays: 'officeDays', otherFacts: 'other' },
    ],
  ])('%o', (values, errors) => {
    expect(factErrors(values)).toEqual(errors);
    expect(factsFromValues(values)).toBe('invalid');
  });
});
