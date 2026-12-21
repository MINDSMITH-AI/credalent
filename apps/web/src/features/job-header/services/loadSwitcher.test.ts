import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// The jobs contract narrows the list to the member's granted jobs; the module is replaced here and that narrowing is proven on
// PostgreSQL in tests/integration/src/jobs.test.ts ("a hiring owner and an interviewer list only their granted job").
const listJobsForDesk = vi.fn();
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobsForDesk }) }));
const { loadSwitcherJobs } = await import('./loadSwitcher.ts');

const desk = (id: string, title: string, stage: string, approved: boolean) => ({
  id,
  title,
  stage,
  rubric: { approved, latest: null },
});

describe('AIV-P1-712: the switcher lists what the Jobs list reads', () => {
  // SAFETY: mutation check: the switcher read from `listJobs` of every job instead of `listJobsForDesk(ctx)` -> this test failed (it listed the ungranted job)
  it('holds only the jobs the contract returned for the member, open ones first', async () => {
    // Faisal Client is granted "Staff Backend Engineer" only: the contract returns just that one.
    listJobsForDesk.mockResolvedValueOnce([desk('j9', 'Staff Backend Engineer', 'collecting_evidence', true)]);
    expect(await loadSwitcherJobs({} as never)).toEqual([
      { id: 'j9', title: 'Staff Backend Engineer', approved: true, closed: false },
    ]);
  });

  it('marks a closed job and one with no approved guide', async () => {
    listJobsForDesk.mockResolvedValueOnce([desk('a', 'A', 'closed', true), desk('b', 'B', 'defining_rubric', false)]);
    expect((await loadSwitcherJobs({} as never)).map((j) => [j.title, j.closed, j.approved])).toEqual([
      ['B', false, false],
      ['A', true, true],
    ]);
  });
});
