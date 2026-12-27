import { CandidateError } from '@credalent/candidates';
import { ForbiddenError, JOBS_IN_REACH, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archivePeople, previewArchive, restorePeople } from './archivePeople.ts';

// AIV-P2-140: the archive actions with the workspace context and the candidates contract faked. The module's own checks,
// on PostgreSQL, are tests/integration/src/archive-restore.test.ts. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const HALA = '0190d4a2-0000-7000-8000-000000000002';
const fake = vi.hoisted(() => ({
  role: 'recruiter' as Role,
  /** Set for a recruiter in a group: the jobs she reaches. */
  reach: undefined as WorkspaceContext['reach'],
  applications: vi.fn(),
  authorize: vi.fn(),
  preview: vi.fn(),
  archive: vi.fn(),
  restore: vi.fn(),
  log: vi.fn(),
}));
const FALCON = '0190d4a2-0000-7000-8000-0000000000f1';
const ctx = () =>
  ({
    userId: 'u1',
    workspaceId: W1,
    role: fake.role,
    status: 'active',
    tx: {},
    ...(fake.reach && { reach: fake.reach }),
  }) as WorkspaceContext;
vi.mock('@credalent/observability', () => ({
  annotateSpan: vi.fn(),
  withSpan: (_: string, fn: () => unknown) => fn(),
  log: { info: fake.log, error: fake.log },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u1',
  getIdentity: () => ({}),
  sessionProof: async () => ({ mfaAt: 1 }),
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/env', () => ({ env: () => ({ ADMIN_SECOND_FACTOR: 'on' }) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => W1,
    withWorkspace: (_s: unknown, _w: string, fn: (c: WorkspaceContext) => unknown) => fn(ctx()),
    authorize: fake.authorize,
  }),
}));
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ previewArchive: fake.preview, archivePeople: fake.archive, restorePeople: fake.restore }),
}));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsOfPeople: fake.applications }) }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: async (_ctx: unknown, id: string) => ({ id, clientId: null }) }),
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  fake.role = 'recruiter';
  fake.reach = undefined;
  fake.applications.mockResolvedValue([]);
  // The module's rule: `candidate.archive` is for admins and recruiters only, and a recruiter in a group names a job.
  fake.authorize.mockImplementation(async (c: WorkspaceContext, _action: string, resource?: object) => {
    if (c.role === 'hiring_owner' || c.role === 'interviewer') throw new ForbiddenError();
    if (c.reach && (!resource || resource === JOBS_IN_REACH)) throw new ForbiddenError();
  });
  fake.archive.mockResolvedValue({ archived: [HALA], blocked: [] });
  fake.restore.mockResolvedValue({ restored: [HALA] });
  fake.preview.mockResolvedValue([]);
});

describe('archive actions', () => {
  it('archives with the reason, and logs counts only, never the reason', async () => {
    await archivePeople({ personIds: [HALA], reason: 'Moved abroad' });
    expect(fake.authorize).toHaveBeenCalledWith(ctx(), 'candidate.archive', undefined);
    expect(fake.archive).toHaveBeenCalledWith(ctx(), { personIds: [HALA], reason: 'Moved abroad' });
    expect(JSON.stringify(fake.log.mock.calls)).not.toContain('Moved abroad');
  });

  // SAFETY: mutation check: replaced workspaceAction's authorize with a no-op -> these 403 cases failed
  it.each(['hiring_owner', 'interviewer'] as const)('403 for %s, and nothing is read or changed', async (role) => {
    fake.role = role;
    await expect(previewArchive({ personIds: [HALA] })).rejects.toThrow('403');
    await expect(archivePeople({ personIds: [HALA], reason: 'Tidy' })).rejects.toThrow('403');
    await expect(restorePeople({ personIds: [HALA], reason: 'Tidy' })).rejects.toThrow('403');
    expect(fake.preview).not.toHaveBeenCalled();
    expect(fake.archive).not.toHaveBeenCalled();
    expect(fake.restore).not.toHaveBeenCalled();
  });

  // AIV-P2-219 (ADR-029 point 11). The candidates module's own checks are tests/integration/src/group-candidates.test.ts.
  describe('for a recruiter in a group', () => {
    beforeEach(() => {
      fake.reach = { jobIds: [FALCON], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    });

    // SAFETY: mutation check: removed `resource` from the preview action -> this test failed (403 on her own job's person)
    it('names a job of hers the person is on, so her own people are archived and restored', async () => {
      fake.applications.mockResolvedValue([{ jobId: FALCON }]);
      expect(await previewArchive({ personIds: [HALA] })).toEqual([]);
      expect(await archivePeople({ personIds: [HALA], reason: 'Moved abroad' })).toEqual({
        archived: [HALA],
        blocked: [],
      });
      expect(await restorePeople({ personIds: [HALA], reason: 'Back' })).toEqual({ restored: [HALA] });
      expect(fake.authorize).toHaveBeenCalledWith(ctx(), 'candidate.archive', { jobId: FALCON, clientId: null });
    });

    it("Scenario Outline: Refused by id. A person only on another group's job is the 403 page, and nothing is read or changed", async () => {
      await expect(previewArchive({ personIds: [HALA] })).rejects.toThrow('403');
      await expect(archivePeople({ personIds: [HALA], reason: 'Tidy' })).rejects.toThrow('403');
      await expect(restorePeople({ personIds: [HALA], reason: 'Tidy' })).rejects.toThrow('403');
      expect(fake.preview).not.toHaveBeenCalled();
      expect(fake.archive).not.toHaveBeenCalled();
      expect(fake.restore).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: rethrew `ask_admin` in orAskAdmin -> this test failed (the action rejected)
    it('someone also on a job she does not see is an admin\'s to archive: "Ask an admin to do this.", no job named', async () => {
      fake.applications.mockResolvedValue([{ jobId: FALCON }]);
      for (const refused of [fake.preview, fake.archive, fake.restore])
        refused.mockRejectedValue(new CandidateError('ask_admin'));
      expect(await previewArchive({ personIds: [HALA] })).toEqual({ askAdmin: true });
      expect(await archivePeople({ personIds: [HALA], reason: 'Tidy' })).toEqual({ askAdmin: true });
      expect(await restorePeople({ personIds: [HALA], reason: 'Tidy' })).toEqual({ askAdmin: true });
    });
  });

  it('refuses no reason, or more than 50 people, before anything is changed', async () => {
    await expect(archivePeople({ personIds: [HALA], reason: '  ' })).rejects.toThrow();
    await expect(
      archivePeople({ personIds: Array.from({ length: 51 }, () => HALA), reason: 'Tidy' }),
    ).rejects.toThrow();
    expect(fake.archive).not.toHaveBeenCalled();
  });
});
