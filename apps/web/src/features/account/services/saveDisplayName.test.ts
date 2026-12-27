import { type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDisplayName } from './saveDisplayName.ts';

// AIV-P1-382: the "Save" server action's own gate, with the workspace context faked. The transaction (name and audit
// commit together, an audit failure keeps the old name), on PostgreSQL, is tests/integration/src/display-name.test.ts.
// Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const AYESHA = '0190d4a2-0000-7000-8000-0000000000a1';
const ZAID = '0190d4a2-0000-7000-8000-0000000000a2';
const fake = vi.hoisted(() => ({ userId: '', role: 'recruiter' as Role, setDisplayName: vi.fn(), record: vi.fn() }));
const ctx = () =>
  ({ userId: fake.userId, workspaceId: W1, role: fake.role, status: 'active', tx: {} }) as WorkspaceContext;
// The files wiring loads the evidence and intake modules, which this test has no use for.
vi.mock('@/server/files', () => ({ getFiles: vi.fn() }));
vi.mock('@credalent/observability', () => ({
  annotateSpan: vi.fn(),
  withSpan: (_: string, fn: () => unknown) => fn(),
}));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => fake.userId,
  getIdentity: () => ({ setDisplayName: fake.setDisplayName }),
  sessionProof: async () => ({ mfaAt: 1 }),
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/env', () => ({ env: () => ({ ADMIN_SECOND_FACTOR: 'on' }) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => W1,
    withWorkspace: (_s: unknown, _w: string, fn: (c: WorkspaceContext) => unknown) => fn(ctx()),
    authorize: async () => {},
  }),
}));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record: fake.record }) }));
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
  fake.userId = AYESHA;
});

describe('saveDisplayName', () => {
  it.each(['admin', 'recruiter', 'hiring_owner', 'interviewer'] as const)(
    "Scenario: a %s saves their own name: the session's user is renamed, audited with an id and no name",
    async (role) => {
      fake.role = role;
      expect(await saveDisplayName({ displayName: '  Ayesha Recruiter ' })).toBe('Ayesha Recruiter');
      expect(fake.setDisplayName).toHaveBeenCalledWith(AYESHA, 'Ayesha Recruiter', { tx: ctx().tx });
      expect(fake.record).toHaveBeenCalledWith(
        { tx: ctx().tx, workspaceId: W1, actor: { type: 'user', id: AYESHA } },
        {
          action: 'member.display_name_changed',
          subject: { type: 'member', id: AYESHA },
          after: { field: 'displayName' },
        },
      );
    },
  );

  // SAFETY: mutation check: removed .strict() from displayNameInput -> this test and profile.test.ts failed (the extra user id was accepted)
  it('Scenario: nobody renames another person: a body that names a user is refused before anything runs', async () => {
    fake.userId = ZAID;
    await expect(saveDisplayName({ displayName: 'Hijacked', userId: AYESHA } as never)).rejects.toThrow();
    expect(fake.setDisplayName).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  it('an empty or too long name is refused before anything runs', async () => {
    await expect(saveDisplayName({ displayName: '   ' })).rejects.toThrow();
    await expect(saveDisplayName({ displayName: 'x'.repeat(121) })).rejects.toThrow();
    expect(fake.setDisplayName).not.toHaveBeenCalled();
  });

  it('the audit entry is written after the name, so a failed audit rolls the name back with the transaction', async () => {
    const order: string[] = [];
    fake.setDisplayName.mockImplementation(async () => void order.push('name'));
    fake.record.mockImplementation(async () => void order.push('audit'));
    await saveDisplayName({ displayName: 'Ayesha' });
    expect(order).toEqual(['name', 'audit']);
  });
});
