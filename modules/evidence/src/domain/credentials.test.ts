import { describe, expect, it } from 'vitest';
import {
  ASKS_FOR,
  askedItem,
  credentialSchema,
  keptLimit,
  ISSUER_CONFIRMED,
  ISSUER_CONFIRMED_LIMIT,
  quotesAnswer,
  reviewedLimit,
  reviewedStrength,
  workReviewSchema,
} from './credentials.ts';

// AIV-P1-561, AIV-P2-114. Synthetic cast only.
const read = { provenance: 'submitted', strength: 'medium', limit: 'x supplied, authorship unverified.' } as const;

describe('what was asked for keeps its limit', () => {
  it.each([
    ['take_home', 'assessment', 'Who did the work is not observed.'],
    ['test_result', 'assessment', 'Provider-reported; method not inspected.'],
    ['portfolio', 'portfolio', 'Candidate-supplied; authorship not confirmed.'],
    ['certificate', 'certification', 'Claim until the issuer confirms it.'],
  ] as const)('%s is stored as %s', (asked, kind, limit) => {
    const source = { kind: ASKS_FOR[asked].kind, label: ASKS_FOR[asked].label };
    expect(source.kind).toBe(kind);
    expect(askedItem(source, read).limit).toContain(limit);
  });

  // SAFETY: mutation check: removed the certification branch of askedItem -> this test failed (submitted at Medium)
  it('a certificate is a claim at most Low until confirmed; any other source passes unchanged', () => {
    expect(askedItem({ kind: 'certification', label: 'Certificate' }, read)).toMatchObject({
      provenance: 'claim',
      strength: 'supporting',
    });
    expect(askedItem({ kind: 'document', label: 'Design document' }, read)).toBe(read);
    const source = { kind: 'certification', label: 'Certificate' } as const;
    expect(keptLimit({ ...source, checkMethod: null })).toEqual({ limit: ASKS_FOR.certificate.limit });
    expect(keptLimit({ ...source, checkMethod: ISSUER_CONFIRMED })).toEqual({ limit: ISSUER_CONFIRMED_LIMIT });
  });

  it("nothing is confirmed without the issuer's https page", () => {
    const base = {
      issuer: 'Example Institute',
      name: 'Testing Foundation',
      awardedOn: null,
      supportsItemId: null,
      confirmed: true,
    };
    expect(credentialSchema.safeParse({ ...base, verificationUrl: null }).success).toBe(false);
    expect(credentialSchema.safeParse({ ...base, verificationUrl: 'http://verify.credalent.example' }).success).toBe(
      false,
    );
    expect(credentialSchema.safeParse({ ...base, verificationUrl: 'https://verify.credalent.example/1' }).success).toBe(
      true,
    );
  });
});

const noted = (note?: string) => workReviewSchema.safeParse({ rating: 'clearly_shown', quote: 'x', note }).success;

describe('a work sample review', () => {
  it('quotes words of the answer, whatever the line breaks', () => {
    const answer = 'I ranked the refund request first\r\nbecause it blocks 40 merchants.';
    expect(quotesAnswer(answer, 'first because it blocks 40 merchants')).toBe(true);
    expect(quotesAnswer(answer, 'it blocks 400 merchants')).toBe(false);
    expect(quotesAnswer(answer, '  ')).toBe(false);
    expect(workReviewSchema.safeParse({ rating: 'clearly_shown', quote: ' ', note: 'Clear.' }).success).toBe(false);
    // A rating can change a score, so it needs its reason, free of contact details.
    expect([noted('Clear.'), noted(), noted('  '), noted('mail karim@example.com')]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  // SAFETY: mutation check: made reviewedStrength return Strong at the level needed, uncapped -> this test failed
  it('is Medium at most at level 4, and Partly or Not shown adds nothing', () => {
    expect(reviewedStrength('strongly_shown', 5)).toEqual({ strength: 'medium', level: 4 });
    expect(reviewedStrength('clearly_shown', 3)).toEqual({ strength: 'medium', level: 3 });
    expect(reviewedStrength('partly_shown', 3).level).toBe(0);
    expect(reviewedStrength('not_shown', 3).level).toBe(0);
    expect(reviewedLimit('hiring_owner')).toBe(
      'A work sample reviewed by the hiring owner: shows the work as sent, not who did it or under what conditions.',
    );
  });
});
