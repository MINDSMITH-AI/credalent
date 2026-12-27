import { API_KEY_NAME_MAX as MODULE_MAX } from '@credalent/identity';
import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_KEY_NAME_MAX } from '../domain/apiKeys.ts';
import { createApiKey, revokeApiKey } from './apiKeys.ts';

// AIV-P2-171: the server actions' own gate and audit, with the workspace context faked. Keys, row-level security and
// the module's role rule on PostgreSQL are tests/integration/src/api-keys.test.ts. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const KEY_ID = '0190d4a2-0000-7000-8000-000000000002';
const fake = vi.hoisted(() => ({
  role: 'admin' as Role,
  authorize: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  record: vi.fn(),
}));
const ctx = () => ({ userId: 'u1', workspaceId: W1, role: fake.role, status: 'active', tx: {} }) as WorkspaceContext;
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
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
vi.mock('@/server/apiKeys', () => ({ getApiKeys: () => ({ create: fake.create, revoke: fake.revoke }) }));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record: fake.record }) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => W1,
    withWorkspace: (_s: unknown, _w: string, fn: (c: WorkspaceContext) => unknown) => fn(ctx()),
    authorize: fake.authorize,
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

beforeEach(() => {
  vi.clearAllMocks();
  fake.role = 'admin';
  // The module's rule: only an admin holds `workspace.settings`.
  fake.authorize.mockImplementation(async (c: WorkspaceContext, action: string) => {
    if (action === 'workspace.settings' && c.role !== 'admin') throw new ForbiddenError();
  });
  fake.create.mockResolvedValue({ id: KEY_ID, key: 'synthetic-key-value' });
  fake.revoke.mockResolvedValue(true);
});

describe('API key actions', () => {
  it('the form and the module agree on the longest name', () => expect(API_KEY_NAME_MAX).toBe(MODULE_MAX));

  it('create returns the key and audits its id only, after the insert', async () => {
    expect(await createApiKey({ name: 'Careers ATS' })).toBe('synthetic-key-value');
    expect(fake.record).toHaveBeenCalledExactlyOnceWith(
      { tx: {}, workspaceId: W1, actor: { type: 'user', id: 'u1' } },
      { action: 'api_key.created', subject: { type: 'api_key', id: KEY_ID } },
    );
    expect(fake.create.mock.invocationCallOrder[0]).toBeLessThan(fake.record.mock.invocationCallOrder[0] ?? 0);
  });

  it('revoke audits the key it revoked', async () => {
    await revokeApiKey({ keyId: KEY_ID });
    expect(fake.record).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      action: 'api_key.revoked',
      subject: { type: 'api_key', id: KEY_ID },
    });
  });

  it("revoking another workspace's key, or a revoked one, is 403 and writes no entry", async () => {
    fake.revoke.mockResolvedValue(false);
    await expect(revokeApiKey({ keyId: KEY_ID })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(fake.record).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: declared both actions as workspaceAction('member.self', ...) -> every row failed (they ran)
  it.each(['recruiter', 'hiring_owner', 'interviewer'] as const)(
    'Scenario: a %s calling create or revoke directly gets 403 and nothing changes',
    async (role) => {
      fake.role = role;
      await expect(createApiKey({ name: 'Careers ATS' })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      await expect(revokeApiKey({ keyId: KEY_ID })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(fake.create).not.toHaveBeenCalled();
      expect(fake.revoke).not.toHaveBeenCalled();
    },
  );
});
