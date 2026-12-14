import { expect, it } from 'vitest';
import { sourceRows } from './sourceCounts.ts';

it('shows LinkedIn and the careers page even at zero, then only the other sources that have applications', () => {
  expect(sourceRows({ total: 0, bySource: {} })).toEqual([
    { source: 'linkedin', count: 0 },
    { source: 'careers_page', count: 0 },
  ]);
  expect(sourceRows({ total: 6, bySource: { linkedin: 3, careers_page: 2, referral: 1, email: 0 } })).toEqual([
    { source: 'linkedin', count: 3 },
    { source: 'careers_page', count: 2 },
    { source: 'referral', count: 1 },
  ]);
});
