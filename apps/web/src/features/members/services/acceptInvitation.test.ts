import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptInvitation } from './acceptInvitation.ts';

// AIV-P1-297: accepting a one-job hiring-owner invitation makes the invitee that job's owner, in the acceptance's
// transaction. The modules are replaced; the owner kept, the interviewer refused, the audit order and row-level security
// are tests/integration/src/jobs.test.ts. Synthetic cast.
const QA = '0190d4a2-0000-7000-9000-000000002970';
const TOKEN = `0190d4a2-0000-7000-8000-000000000001.${'a'.repeat(43)}`;
const ctx = { userId: 'u-huda', workspaceId: 'w1', role: 'hiring_owner', status: 'active', tx: {} };
const fake = vi.hoisted(() => ({
  invitation: {} as Record<string, unknown>,
  user: vi.fn(async (): Promise<{ email: string } | null> => ({ email: 'huda@example.com' })),
  setName: vi.fn(async () => {}),
  accept: vi.fn(),
  assign: vi.fn(async () => true),
  versions: vi.fn(async () => [{ id: 'v1', status: 'awaiting_approval' }]),
  queue: vi.fn(async () => {}),
  activate: vi.fn(async (..._args: unknown[]) => {}),
  email: vi.fn(async () => {}),
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({
    acceptInvitation: async (_user: unknown, _token: string, alongside?: (c: unknown, i: unknown) => Promise<void>) => {
      fake.accept();
      await alongside?.(ctx, fake.invitation);
      return { workspaceId: 'w1' };
    },
  }),
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ assignInvitedOwner: fake.assign, listRubricVersions: fake.versions }),
}));
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({ activatePendingInterviewers: fake.activate }) }));
vi.mock('@/features/interviews/index.ts', () => ({ queueInterviewerEmail: fake.email }));
vi.mock('@/features/rubric/server.ts', () => ({ queueApprovalRequest: fake.queue }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u-huda',
  getIdentity: () => ({ getUser: fake.user, setDisplayName: fake.setName }),
}));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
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

beforeEach(() => vi.clearAllMocks());

describe('accepting an invitation', () => {
  it("a one-job hiring-owner invitation makes the invitee that job's owner, as the inviter's assignment", async () => {
    fake.invitation = invitation({});
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.assign).toHaveBeenCalledWith(ctx, QA, { invitationId: 'inv-1', invitedBy: 'u-ayesha' });
    // A scoring guide waiting for approval goes to her, as on an admin's assignment (AIV-P1-097).
    expect(fake.queue).toHaveBeenCalledWith(ctx, { id: 'v1', status: 'awaiting_approval' });
  });

  // AIV-P1-381
  // SAFETY: mutation check: dropped onlyIfEmpty -> this test failed (the invitation's name could replace the person's own)
  it("the name the inviter typed names the invitee, in the acceptance's transaction, and never replaces their own", async () => {
    fake.invitation = invitation({ name: 'Huda Client', role: 'interviewer' });
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.setName).toHaveBeenCalledWith('u-huda', 'Huda Client', { tx: ctx.tx, onlyIfEmpty: true });
  });

  it('an invitation with no name sets none', async () => {
    fake.invitation = invitation({ name: null });
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.setName).not.toHaveBeenCalled();
  });

  it('a job that kept its owner sends no approval request', async () => {
    fake.invitation = invitation({});
    fake.assign.mockResolvedValueOnce(false);
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.queue).not.toHaveBeenCalled();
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

  // AIV-P1-486: a guest interviewer joins the rounds they were put on before accepting, in the acceptance's transaction.
  it('a guest interviewer joins their rounds as they accept; no other role asks', async () => {
    fake.invitation = invitation({ role: 'interviewer' });
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.activate).toHaveBeenCalledExactlyOnceWith(ctx, 'inv-1', expect.any(Function));
    // AIV-P1-E19: the guest's email for each round they join is from whoever put them on it.
    const alongside = fake.activate.mock.calls[0]?.[2] as (interviewId: string, addedBy: string) => Promise<void>;
    await alongside('i-1', 'u-recruiter');
    expect(fake.email).toHaveBeenCalledExactlyOnceWith(ctx, 'i-1', 'u-recruiter');
    fake.activate.mockClear();
    fake.invitation = invitation({});
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.activate).not.toHaveBeenCalled();
  });

  // AIV-P1-E19: the guest's round email is best effort; a sender that cannot be read never fails the acceptance.
  it('a guest round email that cannot be queued does not fail the acceptance', async () => {
    fake.invitation = invitation({ role: 'interviewer' });
    fake.email.mockRejectedValueOnce(new Error('sender or workspace not found'));
    fake.activate.mockImplementationOnce(async (...args: unknown[]) => {
      await (args[2] as (i: string, a: string) => Promise<void>)('i-1', 'u-recruiter');
    });
    await expect(join()).rejects.toThrow('NEXT_REDIRECT');
    expect(fake.email).toHaveBeenCalledOnce();
  });

  // AIV-P1-302: the module's acceptInvitation writes both the membership and its audit row.
  // SAFETY: mutation check: removed the `!user` redirect in acceptInvitation -> this test failed (it joined)
  it('a session whose user is gone goes to the 403 page and joins nothing', async () => {
    fake.user.mockResolvedValueOnce(null);
    await expect(join()).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(fake.accept).not.toHaveBeenCalled();
  });
});
