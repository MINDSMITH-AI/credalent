import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, expect, it, vi } from 'vitest';
import { exportAuditTrail } from './exportAuditTrail.ts';

const asSystem = vi.hoisted(() => vi.fn());
const authorize = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@credalent/audit/composition', () => ({ createAudit: vi.fn() }));
vi.mock('@credalent/candidates/composition', () => ({ displayNamesInWorkspace: vi.fn() }));
vi.mock('@credalent/intake/composition', () => ({ applicationPeople: vi.fn() }));
vi.mock('@credalent/jobs/composition', () => ({ readJobAsSystem: asSystem }));
vi.mock('@/server/assessment', () => ({ getAssessment: vi.fn() }));
vi.mock('@/server/auth', () => ({ getIdentity: vi.fn() }));
vi.mock('@/server/db', () => ({ getDb: vi.fn() }));
vi.mock('@/server/features', () => ({ featureLock: vi.fn() }));
// The job is hidden from the caller: `getJob` finds nothing.
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => null }) }));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => ({ authorize }), workspaceTimeZone: vi.fn() }));

const JOB = '0190d4a2-0000-7000-8000-00000000d001';
const ctx = { userId: 'u1', workspaceId: 'w1', role: 'recruiter', status: 'active', tx: {} } as WorkspaceContext;
const reach = { jobIds: [], clientIds: [], hiddenJobIds: [], lookJobIds: [] };

beforeEach(() => {
  vi.clearAllMocks();
  asSystem.mockResolvedValue({ clientId: 'c1' });
  authorize.mockRejectedValue(new ForbiddenError());
});

// AIV-P2-215: a recruiter in a group learns nothing of a job outside it, not even that it exists.
// SAFETY: mutation check: dropped `ctx.reach ? null :` -> this test failed (the hidden job answered 403, not "not found")
it('a job hidden from a recruiter in a group is not found, and is never read as the system', async () => {
  expect(await exportAuditTrail({ ...ctx, reach }, JOB, new Date())).toBeNull();
  expect(asSystem).not.toHaveBeenCalled();
  expect(authorize).not.toHaveBeenCalled();
});

it('a hiring owner without the grant is still refused, not told the job is missing', async () => {
  await expect(exportAuditTrail({ ...ctx, role: 'hiring_owner' }, JOB, new Date())).rejects.toBeInstanceOf(
    ForbiddenError,
  );
  expect(asSystem).toHaveBeenCalledOnce();
});
