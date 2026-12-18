import { JobError } from '@credalent/jobs';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setHiddenFromCandidates } from './hideFromCandidates.ts';

// AIV-P1-669: the toggle's server action. The jobs module's own role check and audit are proven on PostgreSQL in
// tests/integration; here the action's refusal paths. Synthetic opaque id only.
const JOB = '0190d4a2-0000-7000-8000-000000001669';
const jobs = { hideJob: vi.fn(), showJob: vi.fn() };
const { forbidden } = vi.hoisted(() => ({
  forbidden: vi.fn(() => {
    throw new Error('403');
  }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => jobs }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ forbidden, notFound: vi.fn(), unstable_rethrow: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe('Scenario: Hiding a job for a confidential search', () => {
  it('hides, then shows', async () => {
    expect(await setHiddenFromCandidates({ jobId: JOB, hidden: true })).toEqual({ ok: true });
    expect(jobs.hideJob).toHaveBeenCalledOnce();
    expect(await setHiddenFromCandidates({ jobId: JOB, hidden: false })).toEqual({ ok: true });
    expect(jobs.showJob).toHaveBeenCalledOnce();
  });

  it('rejects input that is not a job id and a boolean', async () => {
    expect(await setHiddenFromCandidates({ jobId: 'x', hidden: 'yes' })).toEqual({ ok: false, error: 'invalid' });
    expect(jobs.hideJob).not.toHaveBeenCalled();
  });
});

describe('Scenario: A client job that names its client cannot be shown', () => {
  it('answers namesClient, not a failure', async () => {
    jobs.showJob.mockRejectedValueOnce(new JobError('names_client'));
    expect(await setHiddenFromCandidates({ jobId: JOB, hidden: false })).toEqual({ ok: false, error: 'namesClient' });
  });
});

describe('Scenario: Someone who may not publish does not hide', () => {
  // SAFETY: mutation check: dropped the ForbiddenError branch -> this test failed (the action returned failed, not 403)
  it('answers the 403 page when the jobs module refuses', async () => {
    jobs.hideJob.mockRejectedValueOnce(new ForbiddenError());
    await expect(setHiddenFromCandidates({ jobId: JOB, hidden: true })).rejects.toThrow('403');
    expect(forbidden).toHaveBeenCalledOnce();
  });
});
