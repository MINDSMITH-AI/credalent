import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMembers } from './loadMembers.ts';
import { loadRoles } from './loadRoles.ts';

// AIV-P2-208, "Who may open what": each loader asks the module first, and reads nobody when it refuses. The roles and
// the database side are tests/integration/src/team-list.test.ts. Synthetic cast only.
const read = vi.fn((_what: string) => {});
const allowed = new Set<string>();
const workspaces = {
  authorize: vi.fn(async (_ctx: unknown, action: string) => {
    if (!allowed.has(action)) throw new ForbiddenError();
  }),
  getWorkspace: vi.fn(async () => (read('workspace'), { name: 'Meridian Talent', type: 'in_house' })),
  listClients: vi.fn(async () => (read('clients'), [])),
  listJobGrants: vi.fn(async () => (read('grants'), [])),
  listMembers: vi.fn(async () => (read('members'), [{ userId: 'ayesha', role: 'admin', status: 'active' }])),
  listInvitations: vi.fn(async () => (read('invitations'), [])),
  listGroups: vi.fn(async () => (read('groups'), [])),
  ledGroups: vi.fn(async () => (read('own groups'), [])),
  getHandOver: vi.fn(async () => (read('hand-over'), {})),
  // AIV-P2-205: as the module, which gives the waiting change only to the owner it names.
  getOwnerChange: vi.fn(async (): Promise<object | null> => (read('owner change'), null)),
};
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => workspaces,
  workspaceTimeZone: async () => (read('zone'), 'Asia/Dubai'),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUsers: async () => (read('people'), new Map()),
    getUser: async (id: string) => (id === 'yara' ? { id, email: 'yara.r@example.com', displayName: 'Yara R' } : null),
  }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: async () => (read('jobs'), []) }) }));

const ctx = { userId: 'ayesha', workspaceId: 'w1', role: 'admin', tx: {} } as unknown as WorkspaceContext;

beforeEach(() => {
  vi.clearAllMocks();
  allowed.clear();
});

describe('the team list’s loader', () => {
  // SAFETY: mutation check: removed `await workspaces.authorize(ctx, 'member.invite')` from loadMembers -> this test failed
  it('asks for `member.invite` first: a refused member gets the 403 and nothing is read', async () => {
    await expect(loadMembers(ctx)).rejects.toThrow(ForbiddenError);
    expect(workspaces.authorize.mock.calls.map(([, action]) => action)).toEqual(['member.invite']);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the workspace’s people once allowed', async () => {
    allowed.add('member.invite');
    const { rows, workspace } = await loadMembers(ctx);
    expect(workspace).toBe('Meridian Talent');
    expect(rows.map((r) => [r.id, r.self])).toEqual([['ayesha', true]]);
  });
});

describe('the roles page’s loader', () => {
  // SAFETY: mutation check: removed `await workspaces.authorize(ctx, 'team.roles')` from loadRoles -> this test failed
  it('asks for `team.roles` first: a refused member gets the 403 and nothing is read', async () => {
    allowed.add('member.invite');
    await expect(loadRoles(ctx)).rejects.toThrow(ForbiddenError);
    expect(workspaces.authorize.mock.calls.map(([, action]) => action)).toEqual(['team.roles']);
    expect(read).not.toHaveBeenCalled();
  });

  it('a recruiter (`team.roles` without `member.invite`) gets the counts, and no invitation or hand-over is read', async () => {
    allowed.add('team.roles');
    const page = await loadRoles(ctx);
    expect(page.manages).toBe(false);
    expect(page.cards.find((c) => c.role === 'admin')).toEqual({
      role: 'admin',
      people: 1,
      invited: null,
      usesPlace: true,
    });
    expect(read.mock.calls.map(([what]) => what)).toEqual(['members', 'own groups']);
  });
});

// AIV-P2-205: "Stop this change" is shown only to the owner a change of owner names.
describe('Scenario: The owner stops it (what the roles page loads)', () => {
  const owner = { ...ctx, role: 'owner' } as WorkspaceContext;
  beforeEach(() => {
    allowed.add('team.roles').add('member.invite');
    workspaces.listMembers.mockResolvedValue([{ userId: 'ayesha', role: 'owner', status: 'active' }]);
  });

  it('the owner a change names gets who would replace them and the moment it can be stopped until', async () => {
    workspaces.getOwnerChange.mockResolvedValueOnce({ toUserId: 'yara', applyAt: new Date('2026-12-31T09:00:00Z') });
    expect((await loadRoles(owner)).ownerChange).toEqual({ to: 'Yara R', applyAt: '2026-12-31T09:00:00.000Z' });
  });

  it('an owner with no change waiting gets null, so the confirmation of a stop can still be shown', async () => {
    expect((await loadRoles(owner)).ownerChange).toBeNull();
  });

  // SAFETY: mutation check: read the change for every role that manages the team (dropped `ctx.role === 'owner'`) ->
  // this test failed (the change was read for an admin)
  it('an admin or a recruiter is told nothing of it: it is not even read', async () => {
    expect('ownerChange' in (await loadRoles(ctx))).toBe(false);
    expect(workspaces.getOwnerChange).not.toHaveBeenCalled();
  });
});
