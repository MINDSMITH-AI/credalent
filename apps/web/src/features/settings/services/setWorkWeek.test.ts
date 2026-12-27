import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkWeek } from './setWorkWeek.ts';

// AIV-P1-354: the work-week server action's own gate, with the workspace context faked. The module's own check, on
// PostgreSQL, is tests/integration/src/workspaces.test.ts. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const fake = vi.hoisted(() => ({ role: 'admin' as Role, authorize: vi.fn(), setWorkWeek: vi.fn() }));
const ctx = () => ({ userId: 'u1', workspaceId: W1, role: fake.role, status: 'active', tx: {} }) as WorkspaceContext;
// The files wiring loads the evidence and intake modules, which this test has no use for.
vi.mock('@/server/files', () => ({ getFiles: vi.fn() }));
vi.mock('@credalent/observability', () => ({
  annotateSpan: vi.fn(),
  withSpan: (_: string, fn: () => unknown) => fn(),
}));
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
    setWorkWeek: fake.setWorkWeek,
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const change = { workWeek: 'sun_thu' as const, reason: 'Our team works Sunday' };

beforeEach(() => {
  vi.clearAllMocks();
  fake.role = 'admin';
  // The module's rule: only an admin holds `workspace.settings`.
  fake.authorize.mockImplementation(async (c: WorkspaceContext, action: string) => {
    if (action === 'workspace.settings' && c.role !== 'admin') throw new ForbiddenError();
  });
  fake.setWorkWeek.mockResolvedValue({ workWeek: 'sun_thu' });
});

describe('setWorkWeek', () => {
  it('an admin changes the work week with a reason, authorised as a settings change', async () => {
    expect(await setWorkWeek(change)).toBe('sun_thu');
    expect(fake.authorize).toHaveBeenCalledWith(ctx(), 'workspace.settings', undefined);
    expect(fake.setWorkWeek).toHaveBeenCalledWith(ctx(), change);
  });

  // SAFETY: mutation check: declared the action as workspaceAction('member.self', ...) -> every row failed (it ran)
  it.each(['recruiter', 'hiring_owner', 'interviewer'] as const)(
    'Scenario Outline: a %s changing the work week directly is refused with 403 and nothing changes',
    async (role) => {
      fake.role = role;
      await expect(setWorkWeek(change)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(fake.setWorkWeek).not.toHaveBeenCalled();
    },
  );

  it('a change with no reason is refused before anything runs', async () => {
    await expect(setWorkWeek({ workWeek: 'sun_thu', reason: ' ' })).rejects.toThrow();
    expect(fake.setWorkWeek).not.toHaveBeenCalled();
  });
});
