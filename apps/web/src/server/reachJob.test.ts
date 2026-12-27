import { IntakeError } from '@credalent/intake';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jobAddedTo, jobOfPeople } from './reachJob.ts';

// AIV-P2-219 (ADR-029 point 11): the job a server action names to the policy for a recruiter in a group, with intake and
// jobs faked. The policy itself is tests/integration/src/groups.test.ts. Synthetic opaque ids only.
const [F1, D1, LOOK] = ['job-falcon', 'job-dune', 'job-looked-at'];
const fake = vi.hoisted(() => ({ getJob: vi.fn(), applications: vi.fn() }));
vi.mock('./jobs', () => ({ getJobs: () => ({ getJob: fake.getJob }) }));
vi.mock('./intake', () => ({ getIntake: () => ({ listApplicationsOfPeople: fake.applications }) }));

const rana = { role: 'recruiter' } as WorkspaceContext;
const layla = {
  role: 'recruiter',
  reach: { jobIds: [F1, LOOK], clientIds: [], hiddenJobIds: [], lookJobIds: [LOOK] },
} as unknown as WorkspaceContext;

beforeEach(() => {
  vi.resetAllMocks();
  // Row-level security hides the Dune Logistics job from her.
  fake.getJob.mockImplementation(async (_ctx: unknown, id: string) => (id === D1 ? null : { id, clientId: 'c1' }));
});

describe('jobAddedTo', () => {
  it('names no job, and reads none, for anyone not in a group', async () => {
    expect(await jobAddedTo(rana, { jobId: D1 })).toBeUndefined();
    expect(fake.getJob).not.toHaveBeenCalled();
  });

  it("names the job with its client for a recruiter in a group, and another group's job is not found", async () => {
    expect(await jobAddedTo(layla, { jobId: F1 })).toEqual({ jobId: F1, clientId: 'c1' });
    await expect(jobAddedTo(layla, { jobId: D1 })).rejects.toEqual(new IntakeError('job_not_found'));
  });
});

describe('jobOfPeople', () => {
  it('names no job, and reads nothing, for anyone not in a group', async () => {
    expect(await jobOfPeople(rana, ['p1'])).toBeUndefined();
    expect(fake.applications).not.toHaveBeenCalled();
  });

  it('names a job she works on before one she only looks at', async () => {
    fake.applications.mockResolvedValue([{ jobId: LOOK }, { jobId: F1 }]);
    expect(await jobOfPeople(layla, ['p1'])).toEqual({ jobId: F1, clientId: 'c1' });
    fake.applications.mockResolvedValue([{ jobId: LOOK }]);
    expect(await jobOfPeople(layla, ['p1'])).toEqual({ jobId: LOOK, clientId: 'c1' });
  });

  // SAFETY: mutation check: named her first job in reach when the people are on none of her jobs -> this test failed
  // (resolved with the Falcon Pay job)
  it("is 403 for people who are on none of her jobs: intake lists her jobs' applications only", async () => {
    fake.applications.mockResolvedValue([]);
    await expect(jobOfPeople(layla, ['p-on-dune-only'])).rejects.toBeInstanceOf(ForbiddenError);
  });
});
