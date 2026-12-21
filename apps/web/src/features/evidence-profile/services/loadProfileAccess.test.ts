import { JOB_SCOPED_ROLES } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfileAccess } from './loadProfileAccess.ts';

const db = vi.hoisted(() => ({ role: 'recruiter', job: vi.fn(), forJob: vi.fn(), ofPeople: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (run: (ctx: unknown) => unknown) => ({ value: await run({ role: db.role }) }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: db.job }) }));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({ listApplicationsForJob: db.forJob, listApplicationsOfPeople: db.ofPeople }),
}));

const person = '3f1b9a2e-6c4d-4e8a-9b7f-1a2b3c4d5e6f';
const job = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('loadProfileAccess (AIV-P1-709)', () => {
  beforeEach(() => {
    db.role = 'recruiter';
    db.job.mockReset().mockResolvedValue({ id: job });
    db.forJob.mockReset().mockResolvedValue([{ personId: person }]);
    db.ofPeople.mockReset().mockResolvedValue([{ personId: person }]);
  });

  it('answers 404 for a malformed candidate or job id without any read', async () => {
    expect(await loadProfileAccess('nope', undefined)).toBe('notFound');
    expect(await loadProfileAccess(person, 'nope')).toBe('notFound');
    expect(db.job).not.toHaveBeenCalled();
  });

  it('is ok when the person applied for the job, 404 when not', async () => {
    expect(await loadProfileAccess(person, job)).toBe('ok');
    db.forJob.mockResolvedValue([{ personId: 'someone-else' }]);
    expect(await loadProfileAccess(person, job)).toBe('notFound');
  });

  it('is 404 for a missing job, and 403 for a job-scoped member', async () => {
    db.job.mockResolvedValue(null);
    expect(await loadProfileAccess(person, job)).toBe('notFound');
    db.role = JOB_SCOPED_ROLES[0] as string;
    expect(await loadProfileAccess(person, job)).toBe('forbidden');
  });

  it('with no job: ok for an applicant, 404 for nobody, and no read for a job-scoped member', async () => {
    expect(await loadProfileAccess(person, undefined)).toBe('ok');
    db.ofPeople.mockResolvedValue([]);
    expect(await loadProfileAccess(person, undefined)).toBe('notFound');
    db.ofPeople.mockClear();
    db.role = JOB_SCOPED_ROLES[0] as string;
    expect(await loadProfileAccess(person, undefined)).toBe('ok');
    expect(db.ofPeople).not.toHaveBeenCalled();
  });
});
