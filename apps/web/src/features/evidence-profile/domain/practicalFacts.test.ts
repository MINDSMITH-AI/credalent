import { describe, expect, it } from 'vitest';
import { factsDraft, factsOfDraft, type FactsDraft } from '@/features/candidate-apply/domain/practicalDetails.ts';
import { errorKeys, factsDraftSchema, noneGiven } from './practicalFacts.ts';

// AIV-P2-163: the facts dialog's draft as typed, to what the server receives. Synthetic values only.
const NO_PRACTICAL_FACTS = {
  salary: null,
  negotiable: null,
  noticeDays: null,
  rightToWork: null,
  location: null,
  canWorkFromJobLocation: null,
  shifts: [],
};
const draft = (over: Partial<FactsDraft> = {}): FactsDraft => ({ ...factsDraft(null), ...over });

describe('the facts draft', () => {
  it('empty is every fact not given', () => {
    expect(factsDraftSchema.parse(draft())).toEqual(NO_PRACTICAL_FACTS);
    expect(noneGiven(null)).toBe(true);
    expect(noneGiven(NO_PRACTICAL_FACTS)).toBe(true);
    expect(noneGiven({ ...NO_PRACTICAL_FACTS, canWorkFromJobLocation: false })).toBe(false);
  });

  it('amounts go to minor units; more than two decimals and one amount alone are refused', () => {
    expect(factsOfDraft(draft({ salary: { min: '35000.5', max: '40000', currency: 'SAR' } })).salary).toEqual({
      minMinor: 3_500_050,
      maxMinor: 4_000_000,
      currency: 'SAR',
    });
    expect(factsDraftSchema.safeParse(draft({ salary: { min: '1.005', max: '2', currency: 'AED' } })).success).toBe(
      false,
    );
    expect(factsDraftSchema.safeParse(draft({ salary: { min: '35000', max: '', currency: 'AED' } })).success).toBe(
      false,
    );
  });

  it('refuses what is not plain digits ("1e3", "0x10") rather than reading it as a number', () => {
    for (const typed of ['1e3', '0x10', '30 days'])
      expect(factsDraftSchema.safeParse(draft({ noticeDays: typed })).success, typed).toBe(false);
    expect(factsDraftSchema.safeParse(draft({ salary: { min: '1e3', max: '2000', currency: 'AED' } })).success).toBe(
      false,
    );
  });

  it('one ticked shift arrives as a string, none as false: both read as a list', () => {
    expect(factsOfDraft(draft({ shifts: 'night' as never })).shifts).toEqual(['night']);
    expect(factsOfDraft(draft({ shifts: false as never })).shifts).toEqual([]);
  });

  it('round-trips the stored facts', () => {
    const facts = {
      salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' as const },
      negotiable: true,
      noticeDays: 0,
      rightToWork: 'needs_sponsorship' as const,
      location: 'Dubai',
      canWorkFromJobLocation: false,
      shifts: ['day' as const, 'weekend' as const],
    };
    expect(factsDraftSchema.parse(factsDraft(facts))).toEqual(facts);
  });

  it('errorKeys reads each field’s first message one level down, and never the DOM element', () => {
    const ref = { message: 'not this one' };
    expect(
      errorKeys({
        noticeDays: { type: 'custom', message: 'applicationFacts.notice.range', ref } as never,
        salary: { maxMinor: { type: 'custom', message: 'applicationFacts.salary.range' }, ref } as never,
      }),
    ).toEqual({ noticeDays: 'applicationFacts.notice.range', salary: 'applicationFacts.salary.range' });
  });
});
