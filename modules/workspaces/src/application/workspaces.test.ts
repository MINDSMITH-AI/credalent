import { describe, expect, it, vi } from 'vitest';
import type { Member, Role } from '../domain/workspace.ts';
import { workspacesUseCases, type WorkspaceStore } from './workspaces.ts';

const W = '0190d4a2-0000-7000-8000-000000000001';
const members: Member[] = [
  { userId: 'alex', workspaceId: W, role: 'admin', status: 'active', title: null },
  { userId: 'lina', workspaceId: W, role: 'interviewer', status: 'active', title: null },
];

const storeWith = (list: Member[]) => ({
  lockMembers: async () => list,
  updateRole: vi.fn(async () => {}),
  deleteGrantsOf: vi.fn(async () => []),
  readHandOver: async () => null,
  readOwnerChange: async () => null,
  shareWorkspace: async () => ({ status: 'active' }),
  audit: vi.fn(async () => {}),
});

const run = async (from: Role, to: Role, takesPlace: () => Promise<void>) => {
  const store = storeWith([members[0] as Member, { ...(members[1] as Member), role: from }]);
  const { changeRole } = workspacesUseCases({
    inWorkspace: (_id, work) => work(store as unknown as WorkspaceStore, null),
    newId: () => 'id',
    now: () => new Date('2026-12-26T09:00:00Z'),
  });
  const change = changeRole({ workspaceId: W, actorUserId: 'alex', targetUserId: 'lina', role: to }, takesPlace);
  return { store, change };
};

// AIV-P2-207 (ADR-029 point 12): a change from a free role to one that uses a place asks the app first, in the same
// transaction; the app throws at the limit and the role stays.
describe('changeRole and places', () => {
  it.each<[Role, Role, boolean]>([
    ['hiring_owner', 'recruiter', true],
    ['interviewer', 'admin', true],
    ['recruiter', 'admin', false],
    ['admin', 'recruiter', false],
    ['interviewer', 'hiring_owner', false],
    ['recruiter', 'interviewer', false],
  ])('%s to %s asks for a place: %s', async (from, to, asks) => {
    const takesPlace = vi.fn(async () => {});
    await (
      await run(from, to, takesPlace)
    ).change;
    expect(takesPlace).toHaveBeenCalledTimes(asks ? 1 : 0);
  });

  // SAFETY: mutation check: moved `store.updateRole` above the takesPlace call in changeRole -> this test failed (the role was written)
  it('a refused place leaves the role and the audit log as they were', async () => {
    const full = new Error('members limit reached');
    const { store, change } = await run('hiring_owner', 'recruiter', async () => {
      throw full;
    });
    await expect(change).rejects.toBe(full);
    expect(store.updateRole).not.toHaveBeenCalled();
    expect(store.audit).not.toHaveBeenCalled();
  });
});

describe('changeRole and job grants', () => {
  // SAFETY: mutation check: removed the deleteGrantsOf call from changeRole -> the admin and recruiter rows failed
  it.each<[Role, boolean]>([
    ['admin', true],
    ['recruiter', true],
    ['hiring_owner', false],
    ['interviewer', false],
  ])('changing a member to %s deletes their grants: %s', async (role, deleted) => {
    const store = storeWith(members);
    const { changeRole } = workspacesUseCases({
      inWorkspace: (_id, work) => work(store as unknown as WorkspaceStore, null),
      newId: () => 'id',
      now: () => new Date('2026-12-26T09:00:00Z'),
    });
    await changeRole({ workspaceId: W, actorUserId: 'alex', targetUserId: 'lina', role });
    if (deleted) expect(store.deleteGrantsOf).toHaveBeenCalledWith(W, 'lina');
    else expect(store.deleteGrantsOf).not.toHaveBeenCalled();
  });
});
