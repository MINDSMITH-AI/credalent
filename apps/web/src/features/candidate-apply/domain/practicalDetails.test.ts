import { describe, expect, it } from 'vitest';
import { detailsOf, NO_DETAILS, withBasedIn } from './practicalDetails.ts';

// AIV-P2-163: "Practical details (optional)" as the candidate types them, checked by intake's schema. Synthetic values.
describe('detailsOf', () => {
  it('every field empty is no facts at all, never an error', () => {
    expect(detailsOf(NO_DETAILS)).toEqual({
      facts: {
        salary: null,
        negotiable: null,
        noticeDays: null,
        rightToWork: null,
        location: null,
        canWorkFromJobLocation: null,
        shifts: [],
      },
      errors: null,
    });
  });

  it('reads a monthly range in major units as minor units, and the yes or no choices', () => {
    const { facts } = detailsOf({
      ...NO_DETAILS,
      salary: { min: '35000', max: '40000', currency: 'AED' },
      negotiable: 'no',
      noticeDays: '0',
      rightToWork: 'needs_sponsorship',
      shifts: ['weekend', 'day'],
    });
    expect(facts).toMatchObject({
      salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
      negotiable: false,
      noticeDays: 0,
      rightToWork: 'needs_sponsorship',
      shifts: ['day', 'weekend'],
    });
  });

  it('names each refused field by its message key, never its value', () => {
    const { errors } = detailsOf({
      ...NO_DETAILS,
      salary: { min: '48000', max: '35000', currency: 'SAR' },
      noticeDays: '200',
    });
    expect(errors).toEqual({ salary: 'applicationFacts.salary.range', noticeDays: 'applicationFacts.notice.range' });
    expect(JSON.stringify(errors)).not.toMatch(/48000|35000|200/);
  });
});

describe('withBasedIn', () => {
  it('takes "Where you are based" as the location, unless it is longer than the facts allow', () => {
    expect(withBasedIn(NO_DETAILS, ' Dubai, UAE ').location).toBe('Dubai, UAE');
    expect(withBasedIn(NO_DETAILS, 'x'.repeat(81)).location).toBe('');
  });
});
