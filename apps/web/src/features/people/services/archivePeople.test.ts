import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archivePeople, previewArchive, restorePeople } from './archivePeople.ts';

// AIV-P2-140: the archive actions with the workspace context and the candidates contract faked. The module's own checks,
// on PostgreSQL, are tests/integration/src/archive-restore.test.ts. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const HALA = '0190d4a2-0000-7000-8000-000000000002';
const fake = vi.hoisted(() => ({
  role: 'recruiter' as Role,
  authorize: vi.fn(),
  preview: vi.fn(),
  archive: vi.fn(),
  restore: vi.fn(),
  log: vi.fn(),
}));
const ctx = () => ({ userId: 'u1', workspaceId: W1, role: fake.role, status: 'active', tx: {} }) as WorkspaceContext;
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
  // The module's rule: `candidate.archive` is for admins and recruiters only.
  fake.authorize.mockImplementation(async (c: WorkspaceContext) => {
    if (c.role === 'hiring_owner' || c.role === 'interviewer') throw new ForbiddenError();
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

  it('refuses no reason, or more than 50 people, before anything is changed', async () => {
    await expect(archivePeople({ personIds: [HALA], reason: '  ' })).rejects.toThrow();
    await expect(
      archivePeople({ personIds: Array.from({ length: 51 }, () => HALA), reason: 'Tidy' }),
    ).rejects.toThrow();
    expect(fake.archive).not.toHaveBeenCalled();
  });
});
