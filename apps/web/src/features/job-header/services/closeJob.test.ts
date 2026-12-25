import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JobError } from '@credalent/jobs';
import { closeJob } from './closeJob.ts';

// AIV-P1-478: closing a job closes its open evidence requests and revokes its live client links, in the one
// transaction, before the job's own close (audited last by the jobs module). The modules are replaced; each one's
// audit entry is proven against PostgreSQL in tests/integration.
const JOB = '0190d4a2-0000-7000-8000-0000000000c1';
const calls: string[] = [];
const evidence = {
  listOpenRequests: vi.fn(async () => [{ id: 'q1' }, { id: 'q2' }]),
  closeRequest: vi.fn(async (_ctx: object, id: string) => void calls.push(`close ${id}`)),
};
const decisions = {
  listPacks: vi.fn(async () => [{ id: 'p1' }]),
  listShares: vi.fn(async () => [
    { id: 's1', state: 'active' },
    { id: 's2', state: 'revoked' },
    { id: 's3', state: 'expired' },
  ]),
  revokeShare: vi.fn(async (_ctx: object, id: string) => void calls.push(`revoke ${id}`)),
};
const jobs = {
  // As the jobs module runs it: the job's row is locked, then what the close ends, then the close itself (AIV-P1-517).
  closeJob: vi.fn(async (_ctx: object, _id: string, _reason: string, alongside?: () => Promise<void>) => {
    calls.push('job locked');
    await alongside?.();
    calls.push('job closed');
  }),
  getJob: async () => ({ id: 'j', clientId: null }),
  reopenJob: vi.fn(async (..._args: unknown[]) => void calls.push('job reopened')),
};
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@/server/decisions', () => ({ getDecisions: () => decisions }));
vi.mock('@/server/jobs', () => ({ getJobs: () => jobs }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize: async () => {} }),
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ forbidden: vi.fn(), notFound: vi.fn(), unstable_rethrow: vi.fn() }));

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe('Scenario: Closing tells me and closes requests and client links', () => {
  // SAFETY: mutation check: dropped the revoke loop from closeJob -> this test failed (no "revoke s1")
  it('closes both requests and revokes the one active link, then closes the job last', async () => {
    expect(await closeJob({ jobId: JOB, reopen: false, reason: 'Role filled.' })).toEqual({ ok: true });
    expect(calls).toEqual(['job locked', 'close q1', 'close q2', 'revoke s1', 'job closed']);
  });

  it('reopening brings neither back', async () => {
    expect(await closeJob({ jobId: JOB, reopen: true, reason: 'One more place.' })).toEqual({ ok: true });
    expect(calls).toEqual(['job reopened']);
    expect(evidence.listOpenRequests).not.toHaveBeenCalled();
    expect(decisions.listPacks).not.toHaveBeenCalled();
  });

  it.each([
    ['2027-01-31', '2027-01-31'],
    ['', null],
  ])('reopening with the close day %o passes %o to the jobs module (AIV-P1-725)', async (applicationsCloseOn, day) => {
    await closeJob({ jobId: JOB, reopen: true, reason: 'One more place.', applicationsCloseOn });
    expect(jobs.reopenJob).toHaveBeenCalledWith({}, JOB, 'One more place.', day);
  });

  it.each([
    ['application_close_past', 'dayPast'],
    ['application_days_order', 'daysOrder'],
  ] as const)('a close day refused with %s comes back as %s for the field', async (code, error) => {
    jobs.reopenJob.mockRejectedValueOnce(new JobError(code));
    expect(
      await closeJob({ jobId: JOB, reopen: true, reason: 'One more place.', applicationsCloseOn: '2026-12-01' }),
    ).toEqual({ ok: false, error });
  });
});
