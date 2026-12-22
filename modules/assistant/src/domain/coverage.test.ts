import { describe, expect, it } from 'vitest';
import { jobCoverage } from './coverage.ts';

describe('the coverage the assistant states for a job', () => {
  // SAFETY: mutation check: `proven > 0` became `claimed > 0` -> this test failed (the claim counted as backed);
  // the removed-applicant filter dropped -> this test failed (the removed person was assessed and backed)
  it('counts a claim as not backed and leaves out a removed applicant', () => {
    const applications = [
      { personId: 'p1', stage: 'assessing' },
      { personId: 'p2', stage: 'removed' },
    ];
    const rows = [
      {
        candidateId: 'p1',
        skills: [
          { proven: 3, claimed: 3 },
          { proven: 0, claimed: 4 },
          { proven: 0, claimed: 4 },
        ],
      },
      { candidateId: 'p2', skills: [{ proven: 5, claimed: 5 }] },
    ];
    expect(jobCoverage(applications, rows)).toEqual({ backed: 1, total: 3, assessed: 1 });
  });
});
