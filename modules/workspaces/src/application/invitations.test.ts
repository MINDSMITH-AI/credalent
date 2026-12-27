import { describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '../domain/permissions.ts';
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
    const replaceInvitationToken = vi.fn(async (..._args: unknown[]) => owner);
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
    return {
      run: (alongside?: () => Promise<void>) => useCases.reissueInvitationLink(ctx, 'invitation-1', 'job-1', alongside),
      replaceInvitationToken,
      audit,
    };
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
    expect(replaceInvitationToken.mock.calls[0]).toHaveLength(5);
    expect(replaceInvitationToken.mock.calls[0]?.at(-1)).toBe('link');
    expect(audit).toHaveBeenCalledOnce();
  });

  // AIV-P2-208 "Send again" (AGENTS.md 3.6): the email is queued before the audit entry, which stays the last write.
  // SAFETY: mutation check: moved `await alongside?.(invitation, token)` after the audit write -> this test failed
  it('with an email alongside: the channel is email, and the email is queued before the audit entry', async () => {
    const { run, replaceInvitationToken, audit } = setup(async () => {});
    const order: string[] = [];
    audit.mockImplementation(async () => void order.push('audit'));
    await run(async () => void order.push('email'));
    expect(replaceInvitationToken.mock.calls[0]?.at(-1)).toBe('email');
    expect(order).toEqual(['email', 'audit']);
  });

  it('an email that cannot be queued stops the reissue before its audit entry', async () => {
    const { run, audit } = setup(async () => {});
    await expect(run(() => Promise.reject(new Error('no email')))).rejects.toThrow('no email');
    expect(audit).not.toHaveBeenCalled();
  });
});

const useCasesOver = (store: Partial<WorkspaceStore>) =>
  invitationsUseCases<null>({
    storeFor: () => store as WorkspaceStore,
    inWorkspace: (_id, work) => work(store as WorkspaceStore, null),
    newId: () => 'x',
    now: () => new Date('2026-12-26T09:00:00Z'),
    authorize: async () => {},
    grantJobAccess: async () => {},
    revokeJobAccess: async () => {},
  });

const member = (role: string, status = 'active') => ({ role, status });
const invitation = (role: string, state: 'open' | 'expired' | 'accepted' | 'revoked' = 'open') => ({
  role,
  expiresAt: new Date(state === 'expired' ? '2026-12-25T09:00:00Z' : '2026-12-30T09:00:00Z'),
  acceptedAt: state === 'accepted' ? new Date('2026-12-20T09:00:00Z') : null,
  revokedAt: state === 'revoked' ? new Date('2026-12-20T09:00:00Z') : null,
});
const count = (members: unknown[], invitations: unknown[]) =>
  useCasesOver({
    listMembers: async () => members as never,
    listInvitations: async () => invitations as never,
  }).seatsUsed({ tx: null, workspaceId: W1 });

// AIV-P2-207 (ADR-029 point 12): only the owner, admins and recruiters use a place.
describe('seatsUsed', () => {
  // SAFETY: mutation check: removed `&& recruits(m.role)` from seatsUsed -> this test failed (9, not 5); removed
  // `recruits(i.role) &&` -> it failed (6, not 5)
  it("the ticket's team uses 5 places: the owner, 1 admin, 2 recruiters and the invited recruiter", async () => {
    const members = [
      member('owner'),
      member('admin'),
      member('recruiter'),
      member('recruiter'),
      member('hiring_owner'),
      member('hiring_owner'),
      member('interviewer'),
      member('interviewer'),
    ];
    expect(await count(members, [invitation('recruiter'), invitation('interviewer')])).toBe(5);
  });

  it('a removed or invited member and an invitation that is not open use none', async () => {
    const members = [member('owner'), member('admin', 'removed'), member('recruiter', 'invited')];
    const invitations = [
      invitation('admin', 'expired'),
      invitation('recruiter', 'accepted'),
      invitation('recruiter', 'revoked'),
      invitation('hiring_owner'),
    ];
    expect(await count(members, invitations)).toBe(1);
  });
});

// AIV-P2-206 (ADR-029 point 10): nobody is invited as the owner.
describe('inviting an owner', () => {
  // SAFETY: mutation check: removed the `input.role === 'owner'` refusal from invite -> this test failed (the invitation was stored)
  it('is forbidden and stores nothing', async () => {
    const insertInvitation = vi.fn();
    const ctx: WorkspaceContext<null> = { userId: 'u1', workspaceId: W1, role: 'owner', status: 'active', tx: null };
    const invite = useCasesOver({ insertInvitation }).inviteMember(ctx, {
      email: 'yara@example.com',
      role: 'owner',
      title: null,
      jobIds: [],
      clientIds: [],
    });
    await expect(invite).rejects.toThrow(ForbiddenError);
    expect(insertInvitation).not.toHaveBeenCalled();
  });
});
