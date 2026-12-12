import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceContext } from './context.ts';
import { hashToken, invitationsUseCases } from './invitations.ts';
import type { WorkspaceStore } from './workspaces.ts';

const W1 = '0190d4a2-0000-7000-8000-000000000001';

describe('inviteMember', () => {
  it('stores only the hash of the token it returns for the link', async () => {
    const insertInvitation = vi.fn(async (_workspaceId: string, values: Record<string, unknown>) => values);
    const store = {
      insertInvitation,
      readSettings: async () => null,
      audit: async () => {},
    } as unknown as WorkspaceStore;
    const useCases = invitationsUseCases<null>({
      storeFor: () => store,
      inWorkspace: (_id, work) => work(store, null),
      newId: () => 'invitation-1',
      now: () => new Date('2026-11-20T09:00:00Z'),
      authorize: async () => {},
      grantJobAccess: async () => {},
      revokeJobAccess: async () => {},
    });
    const ctx: WorkspaceContext<null> = { userId: 'u1', workspaceId: W1, role: 'admin', status: 'active', tx: null };

    const { token } = await useCases.inviteMember(ctx, {
      email: ' Lina@Example.com ',
      role: 'interviewer',
      title: null,
      jobIds: ['job-1'],
      clientIds: [],
    });

    expect(token.startsWith(`${W1}.`)).toBe(true);
    expect(token.length).toBeGreaterThan(W1.length + 40);
    const stored = insertInvitation.mock.calls[0]?.[1];
    expect(stored).toMatchObject({ tokenHash: hashToken(token), email: 'lina@example.com' });
    expect(JSON.stringify(stored)).not.toContain(token.split('.')[1]);
  });
});

// AIV-P1-517: "Copy the link again" on a closed job's hiring-owner invitation gives nobody new access.
describe('reissueInvitationLink on a job', () => {
  const owner = { id: 'invitation-1', role: 'hiring_owner', jobIds: ['job-1'], clientIds: [] };
  const setup = (jobOpen: () => Promise<void>) => {
    const replaceInvitationToken = vi.fn(async () => owner);
    const audit = vi.fn(async () => {});
    const store = {
      listInvitations: async () => [owner],
      readSettings: async () => null,
      replaceInvitationToken,
      audit,
    } as unknown as WorkspaceStore;
    const useCases = invitationsUseCases<null>({
      storeFor: () => store,
      inWorkspace: (_id, work) => work(store, null),
      newId: () => 'x',
      now: () => new Date('2026-11-20T09:00:00Z'),
      authorize: async () => {},
      grantJobAccess: async () => {},
      revokeJobAccess: async () => {},
      jobOpen,
    });
    const ctx: WorkspaceContext<null> = {
      userId: 'u1',
      workspaceId: W1,
      role: 'recruiter',
      status: 'active',
      tx: null,
    };
    return { run: () => useCases.reissueInvitationLink(ctx, 'invitation-1', 'job-1'), replaceInvitationToken, audit };
  };

  // SAFETY: mutation check: removed `ports.jobOpen?.(ctx, jobId)` from reissueInvitationLink -> this test failed (the token was replaced)
  it('is refused on a closed job: no new token and no audit entry', async () => {
    const closed = new Error('This job is closed. Reopen it to make changes.');
    const { run, replaceInvitationToken, audit } = setup(async () => {
      throw closed;
    });
    await expect(run()).rejects.toBe(closed);
    expect(replaceInvitationToken).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('works once the job is open, and is audited', async () => {
    const { run, replaceInvitationToken, audit } = setup(async () => {});
    await run();
    expect(replaceInvitationToken).toHaveBeenCalledOnce();
    expect(audit).toHaveBeenCalledOnce();
  });
});
