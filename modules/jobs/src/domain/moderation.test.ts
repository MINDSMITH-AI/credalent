import { describe, expect, it } from 'vitest';
import { assertAppealable, listingFlags, moderationDecisionSchema } from './moderation.ts';
import type { PublicJob } from './public-job.ts';

// AIV-P5-026 (#530): the rules over a synthetic published listing (Sample Logistics LLC, personas-style synthetic data).
const listing: PublicJob = {
  slug: 'warehouse-supervisor-0a1b2c3d4e5f',
  title: 'Warehouse Supervisor',
  jobType: 'operations',
  descriptor: 'A logistics company in Jebel Ali',
  location: 'Jebel Ali, Dubai',
  payBand: null,
  description: 'Run the night shift for a team of 12.',
  contract: 'permanent',
  workPattern: 'on_site',
  competencies: [{ name: 'Shift planning', candidateEvidence: 'A rota you ran', levelNeeded: 3 }],
  postedAt: new Date('2026-12-01T09:00:00Z'),
  applicationsOpenOn: null,
  applicationsCloseOn: null,
};

describe('listingFlags', () => {
  it('Scenario: A listing that asks for a photo and an age limit: both, photo first', () => {
    const job = { ...listing, description: 'Send your CV with a recent photo. Age limit of 30.' };
    expect(listingFlags(job)).toEqual([{ rule: 'photo' }, { rule: 'age', limit: 30 }]);
  });

  it('Scenario: A listing that asks applicants to pay', () => {
    expect(listingFlags({ ...listing, description: 'Applicants pay a AED 200 processing fee' })).toEqual([
      { rule: 'pay' },
    ]);
  });

  it('Scenario: "Senior Product Manager, Payments" is not listed for payment', () => {
    expect(listingFlags({ ...listing, title: 'Senior Product Manager, Payments' })).toEqual([]);
  });

  it('Scenario: Operator moderation covers the same kinds (AIV-P1-773)', () => {
    const description = 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.';
    expect(listingFlags({ ...listing, description })).toEqual([
      { rule: 'age', limit: 35 },
      { rule: 'gender' },
      { rule: 'marital' },
      { rule: 'nationality' },
    ]);
    for (const [line, rule] of [
      ['Female candidates only.', 'gender'],
      ['Single applicants preferred.', 'marital'],
      ['Filipino nationals only.', 'nationality'],
    ] as const)
      expect(listingFlags({ ...listing, description: line })).toEqual([{ rule }]);
    expect(
      listingFlags({ ...listing, description: 'Build single sign-on for Arabic speakers. All nationalities welcome.' }),
    ).toEqual([]);
  });

  // S4 of the review: one multi-line pattern over the whole listing took seconds on blank lines.
  it('reads a long, mostly blank listing in well under a second', () => {
    const started = performance.now();
    expect(listingFlags({ ...listing, description: `${'\n'.repeat(50_000)}Women only.` })).toEqual([
      { rule: 'gender' },
    ]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  // Review 2: main matched a label and its value across a line break.
  it('reads a label and its value on two lines as one', () => {
    expect(listingFlags({ ...listing, description: 'Age limit:\n30\nGender:\nMale' })).toEqual([
      { rule: 'age', limit: 30 },
      { rule: 'gender' },
    ]);
  });

  it('reads every public word: a competency the candidate sees counts too', () => {
    const job = {
      ...listing,
      competencies: [{ name: 'Presence', candidateEvidence: 'Photo required', levelNeeded: 2 }],
    };
    expect(listingFlags(job)).toEqual([{ rule: 'photo' }]);
  });
});

describe('moderationDecisionSchema', () => {
  it('"No problem" needs nothing more', () => {
    expect(moderationDecisionSchema.parse({ decision: 'no_problem' })).toEqual({ decision: 'no_problem' });
  });

  it('Scenario: Reason required: "Ask for a fix" and "Remove" are refused without a message and a reason', () => {
    for (const decision of ['fix_asked', 'removed'] as const) {
      expect(moderationDecisionSchema.safeParse({ decision, message: 'Please fix it.', reason: '  ' }).success).toBe(
        false,
      );
      expect(moderationDecisionSchema.safeParse({ decision, message: '', reason: 'Asks for a photo' }).success).toBe(
        false,
      );
      expect(moderationDecisionSchema.parse({ decision, message: ' Please fix it. ', reason: ' A photo ' })).toEqual({
        decision,
        message: 'Please fix it.',
        reason: 'A photo',
      });
    }
  });
});

describe('assertAppealable (AIV-P5-062)', () => {
  const decidedAt = new Date('2026-11-20T09:00:00.000Z');
  const after = (days: number, ms = 0) => new Date(decidedAt.getTime() + days * 86_400_000 + ms);

  it('takes an appeal up to 30 days after the decision, to the moment', () => {
    expect(() => assertAppealable({ decidedAt, appealedAt: null }, after(30))).not.toThrow();
    expect(() => assertAppealable({ decidedAt, appealedAt: null }, after(30, 1))).toThrow('has passed');
  });

  it('refuses a second appeal, whatever the day', () => {
    expect(() => assertAppealable({ decidedAt, appealedAt: after(1) }, after(2))).toThrow('already been appealed');
  });
});
