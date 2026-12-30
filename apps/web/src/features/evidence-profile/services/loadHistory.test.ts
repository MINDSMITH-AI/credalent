import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRoles } from './loadHistory.ts';

// AIV-P1-046: "Across your jobs" reads only the jobs the member may see (`listJobs`, which holds a hiring owner's or
// interviewer's job scope), with intake and assessment faked. Synthetic ids only; the job scope itself runs against
// PostgreSQL in tests/integration/src/jobs.test.ts.
const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'hiring_owner', tx: {} };
const fake = vi.hoisted(() => ({ jobs: vi.fn(), applicants: vi.fn(), ranking: vi.fn(), statuses: vi.fn() }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ listCvStatuses: fake.statuses }) }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }), getApprovedRubricReads: vi.fn() }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.applicants }) }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRanking: fake.ranking }) }));
vi.mock('@/server/interviews', () => ({ getInterviews: vi.fn() }));
vi.mock('@/server/auth', () => ({ getIdentity: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  fake.jobs.mockResolvedValue([
    { id: 'j-ai', title: 'Senior AI Engineer' },
    { id: 'j-design', title: 'Senior Product Designer' },
    { id: 'j-other', title: 'Platform Engineer' },
  ]);
  fake.applicants.mockImplementation(async (_ctx, jobId: string) =>
    jobId === 'j-other' ? [{ personId: 'someone-else' }] : [{ personId: 'x' }, { personId: SARA }],
  );
  fake.ranking.mockImplementation(async (_ctx, jobId: string) =>
    jobId === 'j-design'
      ? { status: 'awaiting_rubric' }
      : {
          status: 'ranked',
          rows: [
            { candidateId: 'x', rank: 1 },
            { candidateId: SARA, rank: 2, backedScore: 46, upperBound: 63, meetsNeed: 3, competencyCount: 6 },
          ],
        },
  );
});

describe('loadRoles', () => {
  it('lists the visible jobs the person applied to, each with its fit, and counts every visible job', async () => {
    expect(await loadRoles(SARA)).toEqual({
      total: 3,
      applied: 2,
      jobs: [
        {
          jobId: 'j-ai',
          title: 'Senior AI Engineer',
          href: `/app/candidates/${SARA}?job=j-ai`,
          best: false,
          fit: {
            status: 'scored',
            rank: 2,
            ranked: 2,
            notAssessed: 0,
            backedScore: 46,
            upperBound: 63,
            meetsNeed: 3,
            competencyCount: 6,
          },
        },
        {
          jobId: 'j-design',
          title: 'Senior Product Designer',
          href: `/app/candidates/${SARA}?job=j-design`,
          best: false,
          fit: { status: 'awaiting_rubric' },
        },
      ],
    });
    // No ranking is read for a job the person did not apply to.
    expect(fake.ranking).not.toHaveBeenCalledWith(ctx, 'j-other');
  });

  it('AIV-P1-776: counts an empty result on an unreadable CV as not assessed', async () => {
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rows: [
        { candidateId: SARA, rank: 1, backedScore: 46, upperBound: 63, meetsNeed: 3, competencyCount: 6 },
        { candidateId: 'x', rank: 2, notYetScored: true },
      ],
    });
    fake.statuses.mockResolvedValue([
      { candidateId: 'x', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null },
    ]);
    expect((await loadRoles(SARA))?.jobs[0]?.fit).toMatchObject({ rank: 1, ranked: 2, notAssessed: 1 });
  });

  // SAFETY: mutation check: read `ranking.rows` instead of `onJobRanking(...)` in loadRoles -> this test failed (rank 2 of 2)
  it('counts nobody removed from a job (AIV-P1-465): Sara reads 1 of 1; a job she was removed from has no position', async () => {
    fake.applicants.mockImplementation(async (_ctx, jobId: string) =>
      jobId === 'j-other'
        ? [{ personId: 'someone-else', stage: 'new' }]
        : jobId === 'j-design'
          ? [{ personId: SARA, stage: 'removed' }]
          : [
              { personId: 'x', stage: 'removed' },
              { personId: SARA, stage: 'assessing' },
            ],
    );
    const roles = await loadRoles(SARA);
    expect(roles?.jobs.map((j) => j.fit)).toEqual([
      expect.objectContaining({ status: 'scored', rank: 1, ranked: 1 }),
      { status: 'removed' },
    ]);
    // AIV-P1-527: the removed job is listed, and is not in the figure.
    // SAFETY: mutation check: counted every listed job as applied -> this test failed (2 instead of 1)
    expect(roles?.applied).toBe(1);
  });

  // AIV-P1-495: the "Choose a job" page of a profile address with no job lists these jobs and no others.
  // SAFETY: mutation check: loadRoles also read a job `listJobs` did not return (the member's granted jobs) -> this test failed
  it('lists only the jobs the member may see, and none when the person is on none of them', async () => {
    fake.jobs.mockResolvedValue([{ id: 'j-design', title: 'Senior Product Designer' }]);
    expect((await loadRoles(SARA))?.jobs.map((j) => j.jobId)).toEqual(['j-design']);
    expect(fake.applicants).toHaveBeenCalledTimes(1);
    expect(fake.applicants).toHaveBeenCalledWith(ctx, 'j-design');
    fake.jobs.mockResolvedValue([{ id: 'j-other', title: 'Platform Engineer' }]);
    expect((await loadRoles(SARA))?.jobs).toEqual([]);
  });

  it('reads nothing for a malformed id', async () => {
    expect(await loadRoles('not-an-id')).toBeNull();
    expect(fake.jobs).not.toHaveBeenCalled();
  });
});
