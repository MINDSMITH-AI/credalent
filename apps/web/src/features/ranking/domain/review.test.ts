import { describe, expect, it } from 'vitest';
import type { CandidateRow } from './ranking.ts';
import { PAGE_SIZE, headline, pageCount, pageOf } from './review.ts';

// The review table's headline and pages (ranking redesign). Synthetic cast only (docs/00-product/personas.md).

const row = (n: number, backedScore: number | null, upperBound = 80): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name: `Candidate ${n}`,
  stage: 'new',
  score:
    backedScore === null
      ? null
      : {
          rank: n,
          backedScore,
          upperBound,
          verifiedScore: null,
          skills: [],
          meetsNeed: 0,
          competencyCount: 6,
          confidence: 'Low',
          missing: [],
          investigate: [],
          band: null,
          assessedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
});

describe('headline', () => {
  it('nobody assessed: none', () => {
    expect(headline([row(1, null)])).toBe('none');
  });

  // SAFETY: mutation check: made headline return 'lead' for a claims-only first row -> this test failed
  it('everyone backed at 0: no evidence-backed lead, however large a claim', () => {
    expect(headline([row(1, 0, 95), row(2, 0, 40)])).toBe('claimsOnly');
  });

  it('one strictly ahead on backed evidence leads; equal backed scores are a tie', () => {
    expect(headline([row(1, 60), row(2, 40)])).toBe('lead');
    expect(headline([row(1, 60, 70), row(2, 60, 99)])).toBe('tied');
  });
});

describe('pages', () => {
  const many = Array.from({ length: PAGE_SIZE * 2 + 3 }, (_, i) => i);

  it('cuts rows into pages of PAGE_SIZE and says where each starts', () => {
    expect(pageCount(many.length)).toBe(3);
    expect(pageOf(many, 1)).toMatchObject({ page: 1, from: PAGE_SIZE, rows: many.slice(PAGE_SIZE, PAGE_SIZE * 2) });
  });

  it('clamps a page past the end to the last page, and an empty list is one page', () => {
    expect(pageOf(many, 9).rows).toEqual([PAGE_SIZE * 2, PAGE_SIZE * 2 + 1, PAGE_SIZE * 2 + 2]);
    expect(pageOf([], 4)).toEqual({ rows: [], page: 0, from: 0 });
    expect(pageCount(0)).toBe(1);
  });
});
