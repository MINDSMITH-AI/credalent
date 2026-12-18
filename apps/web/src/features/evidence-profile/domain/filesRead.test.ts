import { describe, expect, it } from 'vitest';
import { filesReadOf } from './filesRead.ts';

describe('filesReadOf (AIV-P1-193)', () => {
  const selection = {
    commitSha: 'e4f5a6b0000000000000000000000000000000000',
    competencies: [
      { competencyId: 'c-tad', read: ['tests/a.spec.ts'], skipped: 8 },
      { competencyId: 'c-other-job', read: ['tests/b.spec.ts'], skipped: 0 },
    ],
  };

  it('keeps only this job competencies, counts eligible as read plus skipped and shortens the commit', () => {
    expect(
      filesReadOf(
        [
          { sourceId: 's1', repository: 'checkout-e2e', codeSelection: selection },
          { sourceId: 's2', repository: 'notes' },
        ],
        new Map([['c-tad', 'Test automation design']]),
      ),
    ).toEqual([
      {
        sourceId: 's1',
        repository: 'checkout-e2e',
        commit: 'e4f5a6b',
        competencies: [
          { competencyId: 'c-tad', name: 'Test automation design', read: ['tests/a.spec.ts'], eligible: 9 },
        ],
      },
    ]);
  });

  it('a repository chosen for none of this job competencies is left out', () => {
    expect(filesReadOf([{ sourceId: 's1', repository: 'x', codeSelection: selection }], new Map())).toEqual([]);
  });
});
