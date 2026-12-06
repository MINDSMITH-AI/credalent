import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptInvitation } from './acceptInvitation.ts';

// AIV-P1-297: accepting a one-job hiring-owner invitation makes the invitee that job's owner, in the acceptance's
// transaction. The modules are replaced; the owner kept, the interviewer refused, the audit order and row-level security
// are tests/integration/src/jobs.test.ts. Synthetic cast.
const QA = '0190d4a2-0000-7000-9000-000000002970';
const TOKEN = `0190d4a2-0000-7000-8000-000000000001.${'a'.repeat(43)}`;
const ctx = { userId: 'u-huda', workspaceId: 'w1', role: 'hiring_owner', status: 'active', tx: {} };
const fake = vi.hoisted(() => ({ invitation: {} as Record<string, unknown>, assign: vi.fn(async () => true) }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({
    acceptInvitation: async (_user: unknown, _token: string, alongside?: (c: unknown, i: unknown) => Promise<void>) => {
      await alongside?.(ctx, fake.invitation);
      return { workspaceId: 'w1' };
    },
  }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ assignInvitedOwner: fake.assign }) }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u-huda',
  getIdentity: () => ({ getUser: async () => ({ email: 'huda@example.com' }) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: () => {
    throw new Error('NEXT_REDIRECT');
  },
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
}));

const join = () => {
  const form = new FormData();
  form.set('token', TOKEN);
  return acceptInvitation({ error: null }, form);
};
const invitation = (changes: Record<string, unknown>) => ({
  id: 'inv-1',
  role: 'hiring_owner',
  jobIds: [QA],
  clientIds: [],
  invitedBy: 'u-ayesha',
  ...changes,
});

beforeEach(() => fake.assign.mockClear());

describe('accepting an invitation', () => {
  it("a one-job hiring-owner invitation makes the invitee that job's owner, as the inviter's assignment", async () => {
    fake.invitation = invitation({});
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.assign).toHaveBeenCalledWith(ctx, QA, { invitationId: 'inv-1', invitedBy: 'u-ayesha' });
  });

  it.each([
    ['an interviewer invitation', { role: 'interviewer' }],
    ['a hiring owner for two jobs', { jobIds: [QA, '0190d4a2-0000-7000-9000-000000002971'] }],
    ["a client's hiring owner", { jobIds: [], clientIds: ['c-dune'] }],
  ])('%s changes no job', async (_, changes) => {
    fake.invitation = invitation(changes);
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.assign).not.toHaveBeenCalled();
  });
});
