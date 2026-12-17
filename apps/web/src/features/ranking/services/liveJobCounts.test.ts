import { describe, expect, it, vi } from 'vitest';
import { loadLiveJobCounts } from './liveJobCounts.ts';

// AIV-P1-527: "In N jobs", read over the jobs the member may see. Synthetic ids only.
const fake = vi.hoisted(() => ({ jobs: vi.fn(), list: vi.fn() }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));

describe('loadLiveJobCounts', () => {
  // SAFETY: mutation check: counted every application, removed and withdrawn too -> this test failed
  it('counts a person once per job they live on, and not on a job they were removed from or withdrew from', async () => {
    fake.jobs.mockResolvedValue([{ id: 'j1' }, { id: 'j2' }, { id: 'j3' }, { id: 'j4' }]);
    fake.list.mockImplementation(async (_ctx: unknown, jobId: string) => [
      { personId: 'rana', stage: jobId === 'j3' ? 'removed' : jobId === 'j4' ? 'withdrawn' : 'assessing' },
      { personId: 'omar', stage: 'new' },
    ]);
    expect(await loadLiveJobCounts({} as never)).toEqual({ rana: 2, omar: 4 });
  });

  // SAFETY: only the jobs `listJobs` returns are read, so a job-scoped member's count never widens past their grants.
  it('reads only the jobs the contract lists for the member', async () => {
    fake.jobs.mockResolvedValue([{ id: 'j1' }]);
    fake.list.mockClear();
    await loadLiveJobCounts({} as never);
    expect(fake.list.mock.calls.map(([, jobId]) => jobId)).toEqual(['j1']);
  });
});
