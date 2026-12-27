import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceError } from '@credalent/workspaces';
import type { ZodType } from 'zod';
import { initialInviteState, initialManageState } from '../domain/members.ts';
import { copyInviteLinkAgain, handOverWorkspace, inviteToJob, inviteMember, manageMember } from './memberActions.ts';

// AIV-P2-060: removing a member also takes them off the jobs they own, in the removal's transaction and before it, so
// no scoring guide email reaches them. The database side is tests/integration/src/workspaces.test.ts. Synthetic cast.

const HEAD = '0190d4a2-0000-7000-8000-0000000052bb'; // Head of Engineering, hiring owner of Senior AI Engineer
const calls: string[] = [];
const ctx = { userId: 'admin', workspaceId: 'w1', role: 'admin', status: 'active', tx: {} };
const jobs = {
  listJobs: vi.fn(async () => [
    { id: 'sae', hiringOwnerUserId: HEAD },
    { id: 'spd', hiringOwnerUserId: 'design-director' },
    { id: 'pm', hiringOwnerUserId: null },
  ]),
  changeHiringOwner: vi.fn(async (_ctx: unknown, jobId: string, owner: string | null) => {
    calls.push(`owner ${jobId} ${owner}`);
  }),
  getJob: vi.fn(async (_ctx: unknown, jobId: string) => (jobId === QA ? { id: QA } : null)),
};
// The invitation a new link is asked for: open unless a test expires it.
let listed: { id: string; role: string; acceptedAt: null; revokedAt: null; expiresAt: Date }[] = [];
const invitationUntil = (expiresAt: Date, role = 'recruiter') => [
  { id: HEAD, role, acceptedAt: null, revokedAt: null, expiresAt },
];
const workspaces = {
  authorize: vi.fn(async (_ctx: unknown, action: string) => {
    calls.push(`authorize ${action}`);
  }),
  // As the module: a change that takes a place asks `takesPlace` in its transaction, before the role is written.
  changeRole: vi.fn(
    async (input: { targetUserId: string; role: string }, takesPlace?: (c: unknown) => Promise<void>) => {
      if (takesPlaceAsked) await takesPlace?.(ctx);
      calls.push(`role ${input.targetUserId} ${input.role}`);
    },
  ),
  askHandOver: vi.fn(async (_ctx: unknown, userId: string) => void calls.push(`ask ${userId}`)),
  endHandOver: vi.fn(async () => void calls.push('end')),
  acceptHandOver: vi.fn(async () => void calls.push('accept')),
  undoHandOver: vi.fn(async () => void calls.push('undo')),
  removeMember: vi.fn(async (_ctx: unknown, userId: string) => {
    calls.push(`remove ${userId}`);
  }),
  inviteMember: vi.fn(async (_ctx: unknown, _input: unknown, alongside?: unknown) => {
    calls.push(`invite ${alongside ? 'with email' : 'link only'}`);
    return { invitation: { expiresAt: EXPIRES }, token: TOKEN };
  }),
  inviteToJob: vi.fn(async (_ctx: unknown, input: { jobId: string }, alongside?: unknown) => {
    calls.push(`invite owner ${input.jobId} ${alongside ? 'with email' : 'link only'}`);
    if (alongside) await (alongside as (sent: unknown, token: string) => Promise<void>)({}, TOKEN);
    return { invitation: { email: 'huda@example.com', expiresAt: EXPIRES }, token: TOKEN };
  }),
  listInvitations: vi.fn(async () => listed),
  listJobInvitations: vi.fn(async () => listed),
  reissueInvitationLink: vi.fn(async (_ctx: unknown, invitationId: string, jobId?: string) => {
    calls.push(`reissue ${invitationId}${jobId ? ` for ${jobId}` : ''}`);
    return { invitation: { email: 'hassan@example.com', expiresAt: EXPIRES }, token: TOKEN };
  }),
};
const EXPIRES = new Date('2026-12-07T09:00:00Z');
const QA = '0190d4a2-0000-7000-9000-000000001281'; // Senior QA Automation Engineer (E2E run 6 Dec)
const TOKEN = '0190d4a2-0000-7000-8000-000000000001.secret+token';
let outbound = false;
let refused = false;
let takesPlaceAsked = false;

// The plan has every feature here; the guards have their own tests (server/features.test.ts).
const featureLock = vi.fn(async (..._args: unknown[]): Promise<object | null> => null);
vi.mock('@/server/features', () => ({
  featureLock: (...args: unknown[]) => featureLock(...args),
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => jobs }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => workspaces,
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => {
    // As the real one when the admin's role changed after the page loaded: forbidden() carries this digest.
    if (refused)
      throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
    return { value: await fn(ctx) };
  },
  // As the real one: validate the input, authorise the action in the context, then run the handler.
  workspaceAction:
    <I, R>(action: string, handler: (c: typeof ctx, input: I) => Promise<R>, options: { input: ZodType<I> }) =>
    async (raw: unknown) => {
      const input = options.input.parse(raw);
      await workspaces.authorize(ctx, action);
      return handler(ctx, input);
    },
}));
// Where email goes out: what "Send again" queues (AIV-P2-208). Null: email is not configured.
const queued: { ctx: unknown; email: { template: string; to: string; data: { link: string } } }[] = [];
let notifications: object | null = null;
vi.mock('@/server/notifications', () => ({
  getNotifications: () => notifications,
  outboundOn: () => outbound,
  senderFor: async () => null,
}));
const oauth = {
  revokeGrantsOf: vi.fn(async (_userId: string, _within: unknown) => {
    calls.push('revoke grants');
    return ['grant-claude', 'grant-chatgpt'];
  }),
};
const audit = { record: vi.fn(async (_ctx: unknown, _entry: unknown) => void calls.push('audit')) };
vi.mock('@/server/oauth', () => ({ getOAuth: () => oauth }));
vi.mock('@/server/teams', () => ({
  getTeams: () => ({
    endTeamsConnection: async (_ctx: unknown, userId: string, reason: string) =>
      void calls.push(`teams ${userId} ${reason}`),
  }),
}));
vi.mock('@/server/operator', () => ({ getAudit: () => audit }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
const logged: unknown[] = [];
vi.mock('@credalent/observability', () => ({ log: { error: (...args: unknown[]) => logged.push(args) } }));

const remove = (userId: string) => {
  const form = new FormData();
  form.set('intent', 'remove');
  form.set('userId', userId);
  return manageMember(initialManageState, form);
};

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  listed = invitationUntil(new Date(Date.now() + 86_400_000));
  featureLock.mockReset();
  logged.length = 0;
  refused = false;
  takesPlaceAsked = false;
  notifications = null;
  queued.length = 0;
});

describe('Scenario: A removed hiring owner is not emailed', () => {
  // SAFETY: mutation check: dropped the changeHiringOwner loop from removeMember -> this test failed
  it('only an admin goes on; the jobs he owns lose their hiring owner before he is removed, and no other job changes', async () => {
    expect(await remove(HEAD)).toEqual({ error: null, done: 1, link: null });
    expect(calls).toEqual([
      'authorize member.invite',
      'owner sae null',
      'revoke grants',
      'audit',
      'audit',
      `teams ${HEAD} membership_ended`,
      `remove ${HEAD}`,
    ]);
  });
});

describe('Scenario: Removing a member cuts their connections', () => {
  it('ends their Microsoft Teams connection in the removal transaction, before the removal (AIV-P1-198)', async () => {
    await remove(HEAD);
    expect(calls.slice(-2)).toEqual([`teams ${HEAD} membership_ended`, `remove ${HEAD}`]);
  });

  // SAFETY: mutation check: dropped the revokeGrantsOf loop from removeMember -> this test failed
  it('revokes every grant of his in the removal transaction, each audited with the reason membership_ended', async () => {
    expect(await remove(HEAD)).toEqual({ error: null, done: 1, link: null });
    expect(oauth.revokeGrantsOf).toHaveBeenCalledWith(HEAD, ctx);
    for (const grantId of ['grant-claude', 'grant-chatgpt'])
      expect(audit.record).toHaveBeenCalledWith(
        { tx: ctx.tx, workspaceId: 'w1', actor: { type: 'user', id: 'admin' } },
        {
          action: 'connector.grant_revoked',
          subject: { type: 'member', id: HEAD },
          note: 'membership_ended',
          after: { grantId },
        },
      );
  });
});

const invite = (name = '') => {
  const form = new FormData();
  form.set('email', 'hassan@example.com');
  form.set('name', name);
  form.set('role', 'hiring_owner');
  form.set('title', 'Head of Engineering');
  form.append('jobIds', 'aaaaaaaa-0000-4000-8000-000000000001');
  return inviteMember(initialInviteState, form);
};

// AIV-P1-205: with outbound email off the invitation is made with no email alongside and its link returned once.
describe('Scenario: Creating an invitation shows a single-use link once', () => {
  const job = { id: 'aaaaaaaa-0000-4000-8000-000000000001', hiringOwnerUserId: null };

  it('outbound off: nothing is emailed and the link carries the token only', async () => {
    outbound = false;
    jobs.listJobs.mockResolvedValueOnce([job]);
    const state = await invite();
    expect(calls).toEqual(['authorize member.invite', 'invite link only']);
    expect(state.invited).toEqual({
      email: 'hassan@example.com',
      expiresAt: EXPIRES.toISOString(),
      path: `/invite?${new URLSearchParams({ token: TOKEN })}`,
    });
    expect(state.invited?.path).not.toContain('hassan');
  });

  // AIV-P1-381: the name typed at invite is stored with the invitation, and none typed is no name.
  it('passes the invitee’s display name to the invitation, or null when left empty', async () => {
    outbound = false;
    jobs.listJobs.mockResolvedValue([job]);
    await invite('Hassan Idris');
    await invite();
    const names = workspaces.inviteMember.mock.calls.map((c) => (c[1] as { name: string | null }).name);
    expect(names.slice(-2)).toEqual(['Hassan Idris', null]);
  });

  it('outbound on: the email is queued alongside and no link is shown', async () => {
    outbound = true;
    jobs.listJobs.mockResolvedValueOnce([job]);
    const state = await invite();
    expect(calls).toEqual(['authorize member.invite', 'invite with email']);
    expect(state.invited?.path).toBeNull();
  });

  it('"Make a new link" returns the new link once', async () => {
    outbound = false;
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', HEAD);
    const state = await manageMember(initialManageState, form);
    expect(calls).toEqual([`reissue ${HEAD}`]);
    // An open invitation holds its seat already, so the limit is not asked.
    expect(featureLock).not.toHaveBeenCalled();
    expect(state).toMatchObject({ error: null, done: 1, link: { email: 'hassan@example.com' } });
    expect(state.link?.path.startsWith('/invite?token=')).toBe(true);
  });
});

// AIV-P2-208, "Invitations": "Send again" reuses the new-link path and, where email goes out, emails the new link.
describe('Scenario: "Send again" replaces the link and emails it', () => {
  const sendAgain = () => {
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', HEAD);
    return manageMember(initialManageState, form);
  };
  const sent = {
    id: HEAD,
    email: 'hassan@example.com',
    role: 'recruiter',
    jobIds: [],
    clientIds: [],
    expiresAt: EXPIRES,
  };

  // SAFETY: mutation check: dropped `if (outboundOn()) await queueInvitationEmail(...)` from the reissue -> this test failed
  it('outbound on: the new link is emailed in the same transaction and never shown, whoever sent the first one', async () => {
    outbound = true;
    notifications = {
      origin: 'https://app.credalent.example',
      notifications: { queueEmail: async (within: unknown, email: never) => void queued.push({ ctx: within, email }) },
    };
    workspaces.reissueInvitationLink.mockResolvedValueOnce({ invitation: sent as never, token: TOKEN });
    expect(await sendAgain()).toEqual({ error: null, done: 1, link: null });
    expect(queued).toHaveLength(1);
    expect(queued[0]?.ctx).toEqual({ tx: ctx.tx, workspaceId: 'w1' });
    expect(queued[0]?.email).toMatchObject({ template: 'member-invitation', to: 'hassan@example.com', causedBy: HEAD });
    expect(queued[0]?.email.data.link).toBe(
      `https://app.credalent.example/invite?${new URLSearchParams({ token: TOKEN })}`,
    );
  });

  it('outbound on but email cannot be queued: the change fails as a whole, and no link is handed out', async () => {
    outbound = true;
    workspaces.reissueInvitationLink.mockResolvedValueOnce({ invitation: sent as never, token: TOKEN });
    expect(await sendAgain()).toEqual({ error: 'failed', done: 0, link: null });
  });

  it('an ended link takes a place again when its role uses one: at the limit nothing is reissued', async () => {
    listed = invitationUntil(new Date(Date.now() - 1000));
    featureLock.mockResolvedValueOnce({ error: 'quota_reached', feature: 'core.members' });
    expect(await sendAgain()).toMatchObject({ error: 'quota_reached', feature: 'core.members', link: null });
    expect(workspaces.reissueInvitationLink).not.toHaveBeenCalled();
  });
});

describe("Scenario: The invitee's email and the token stay out of logs", () => {
  // SAFETY: mutation check: logged error.message in logFailure -> this test failed (the email and token were logged)
  it('a failed invite or new link logs neither, even when the error repeats them', async () => {
    outbound = false;
    jobs.listJobs.mockResolvedValueOnce([{ id: 'aaaaaaaa-0000-4000-8000-000000000001', hiringOwnerUserId: null }]);
    workspaces.inviteMember.mockRejectedValueOnce(new Error(`duplicate hassan@example.com ${TOKEN}`));
    expect((await invite()).error).toBe('failed');
    workspaces.reissueInvitationLink.mockRejectedValueOnce(new Error(`no row for hassan@example.com ${TOKEN}`));
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', HEAD);
    expect((await manageMember(initialManageState, form)).error).toBe('failed');
    expect(logged).toHaveLength(2);
    const text = JSON.stringify(logged);
    expect(text).not.toContain('hassan@example.com');
    expect(text).not.toContain(TOKEN.split('.')[1]);
  });
});

// AIV-P1-280: "Invite a hiring owner" from Add a job and the job header. The module's refusal of an interviewer and the
// one-job grant are tests/integration/src/workspaces.test.ts.
describe('Scenario: Invite a hiring owner for one job', () => {
  const huda = {
    jobId: QA,
    role: 'hiring_owner' as const,
    name: 'Huda Client',
    email: 'huda@example.com',
    reason: 'Signs off the hire for this job',
  };

  // SAFETY: mutation check: authorised member.invite instead of job.invite -> this test failed (AIV-P1-280)
  it("authorises job.invite, checks the job is the workspace's, and with email off returns the link once", async () => {
    outbound = false;
    expect(await inviteToJob(huda)).toEqual({
      ok: true,
      link: {
        email: 'huda@example.com',
        expiresAt: EXPIRES.toISOString(),
        path: `/invite?${new URLSearchParams({ token: TOKEN })}`,
      },
    });
    expect(calls).toEqual(['authorize job.invite', `invite owner ${QA} link only`]);
    expect(jobs.getJob).toHaveBeenCalledWith(ctx, QA);
  });

  it('with email on, the email is queued in the transaction: one that cannot queue invites nobody, and logs no address', async () => {
    outbound = true;
    // getNotifications() is null in this test, so queueing throws, as it does where email is not configured.
    expect(await inviteToJob(huda)).toEqual({ ok: false });
    expect(calls).toEqual(['authorize job.invite', `invite owner ${QA} with email`]);
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain('huda');
  });

  // SAFETY: mutation check: dropped the getJob check from inviteToJob -> this test failed (another job was invited to)
  it("another workspace's job, or a malformed form, invites nobody", async () => {
    outbound = false;
    expect(await inviteToJob({ ...huda, jobId: '0190d4a2-0000-7000-9000-000000009999' })).toEqual({ ok: false });
    expect(await inviteToJob({ ...huda, email: 'huda' })).toEqual({ ok: false });
    expect(workspaces.inviteToJob).not.toHaveBeenCalled();
  });

  it("'Copy the link again' makes a new link for this job's invitation", async () => {
    const result = await copyInviteLinkAgain({ jobId: QA, invitationId: HEAD });
    expect(calls).toEqual(['authorize job.invite', `reissue ${HEAD} for ${QA}`]);
    expect(result).toMatchObject({ ok: true, link: { email: 'hassan@example.com' } });
  });
});

// AIV-P1-301: a form action's rejection never shows the 403 page, but its redirect is followed.
describe('Scenario: A refused member action shows the No access page', () => {
  // SAFETY: mutation check: removed refusedToNoAccess from the catch -> these tests failed (the 403 digest was rethrown)
  it('inviteMember redirects to /no-access and stores nothing', async () => {
    refused = true;
    await expect(invite()).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
    expect(workspaces.inviteMember).not.toHaveBeenCalled();
  });

  it('manageMember redirects to /no-access and changes nothing', async () => {
    refused = true;
    await expect(remove(HEAD)).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
    expect(workspaces.removeMember).not.toHaveBeenCalled();
  });
});

const role = (to = 'recruiter') => {
  const form = new FormData();
  form.set('intent', 'role');
  form.set('userId', HEAD);
  form.set('role', to);
  return manageMember(initialManageState, form);
};

describe('Scenario: Changing a role', () => {
  // SAFETY: mutation check: dropped the changeRole call -> this test failed (the role was never changed)
  it('authorises the admin, then changes the role of the member named, in the workspace the server holds', async () => {
    expect(await role()).toEqual({ error: null, done: 1, link: null });
    expect(calls).toEqual(['authorize member.invite', `role ${HEAD} recruiter`]);
    expect(workspaces.changeRole).toHaveBeenCalledWith(
      { workspaceId: 'w1', actorUserId: 'admin', targetUserId: HEAD, role: 'recruiter' },
      expect.any(Function),
    );
  });

  it('a member who no longer schedules interviews loses their Microsoft Teams connection, after the change (AIV-P1-198)', async () => {
    await role('interviewer');
    expect(calls.slice(-2)).toEqual([`role ${HEAD} interviewer`, `teams ${HEAD} role_changed`]);
  });

  // SAFETY: mutation check: removed refusedToNoAccess from manageMember -> this test failed (the 403 digest was rethrown)
  it('a refused admin is sent to /no-access and no role changes', async () => {
    refused = true;
    await expect(role()).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access') });
    expect(workspaces.changeRole).not.toHaveBeenCalled();
  });
});

const atLimit = { error: 'quota_reached', feature: 'core.members' };

// AIV-P2-207 (ADR-029 point 12): only the owner, admins and recruiters use a place.
describe('Scenario: At the limit, free roles still join', () => {
  const job = { id: 'aaaaaaaa-0000-4000-8000-000000000001', hiringOwnerUserId: null };
  const inviteAs = (as: string) => {
    const form = new FormData();
    form.set('email', 'priya@example.com');
    form.set('role', as);
    if (as === 'hiring_owner' || as === 'interviewer') form.append('jobIds', job.id);
    return inviteMember(initialInviteState, form);
  };
  beforeEach(() => {
    jobs.listJobs.mockResolvedValue([job]);
    featureLock.mockResolvedValue(atLimit);
  });

  // SAFETY: mutation check: made placeLock ask the limit for every role -> the two free rows failed (refused)
  // SAFETY: mutation check: made placeLock answer null for every role -> the two paying rows failed (invited)
  it.each([
    ['interviewer', true],
    ['hiring_owner', true],
    ['recruiter', false],
    ['admin', false],
  ])('at the limit a %s is invited: %s', async (as, invited) => {
    const state = await inviteAs(as);
    if (invited) expect(state).toMatchObject({ error: null, invited: { email: 'priya@example.com' } });
    else expect(state).toMatchObject({ ...atLimit, invited: null });
    expect(workspaces.inviteMember).toHaveBeenCalledTimes(invited ? 1 : 0);
    expect(featureLock).toHaveBeenCalledTimes(invited ? 0 : 1);
  });

  it('a hiring owner or guest interviewer invited to one job is free too', async () => {
    const input = { jobId: QA, name: 'Huda Client', email: 'huda@example.com', reason: 'Signs off the hire' };
    for (const as of ['hiring_owner', 'interviewer'] as const)
      expect(await inviteToJob({ ...input, role: as })).toMatchObject({ ok: true });
    expect(featureLock).not.toHaveBeenCalled();
  });

  it('nobody is invited as the owner: the form is refused before anything is asked', async () => {
    expect(await inviteAs('owner')).toMatchObject({ error: 'failed', invited: null });
    expect(calls).toEqual([]);
  });
});

describe('a role change the module refuses with a reason', () => {
  // SAFETY: mutation check: removed the last_admin and undo_open mapping from manageMember -> both rows failed ("failed")
  it.each([
    ['last_admin', 'lastAdmin'],
    ['undo_open', 'undoOpen'],
  ] as const)('%s is shown as %s, and nothing else changes', async (code, error) => {
    workspaces.changeRole.mockRejectedValueOnce(new WorkspaceError(code));
    expect(await role()).toEqual({ error, done: 0, link: null });
  });
});

describe('Scenario: A role change can need a place', () => {
  // SAFETY: mutation check: dropped the takesPlace callback from manageMember's changeRole call -> this test failed
  // (the role was changed at the limit)
  it('at the limit the change is refused, with the limit as the reason, and the role stays', async () => {
    takesPlaceAsked = true;
    featureLock.mockResolvedValueOnce(atLimit);
    expect(await role('recruiter')).toEqual({ ...atLimit, done: 0, link: null });
    expect(calls).toEqual(['authorize member.invite']);
    expect(featureLock).toHaveBeenCalledWith(ctx, 'core.members');
  });

  it('with a place left the role changes', async () => {
    takesPlaceAsked = true;
    expect(await role('recruiter')).toEqual({ error: null, done: 1, link: null });
    expect(calls.at(-1)).toBe(`role ${HEAD} recruiter`);
  });

  it('a change to a free role never asks the limit, even when the module asks for a place', async () => {
    takesPlaceAsked = true;
    featureLock.mockResolvedValueOnce(atLimit);
    expect(await role('interviewer')).toMatchObject({ error: null, done: 1 });
    expect(featureLock).not.toHaveBeenCalled();
  });
});

// AIV-P2-206: each step goes to its own use case, which authorises it; a refusal is the 403 page.
describe('Scenario: Hand over', () => {
  it.each([
    [{ intent: 'ask', userId: HEAD } as const, `ask ${HEAD}`],
    [{ intent: 'end' } as const, 'end'],
    [{ intent: 'accept' } as const, 'accept'],
    [{ intent: 'undo' } as const, 'undo'],
  ])('%o', async (input, call) => {
    expect(await handOverWorkspace(input)).toEqual({ ok: true });
    expect(calls).toEqual(['authorize owner.hand_over_answer', call]);
  });

  it('handing over to nobody is refused before anything is asked', async () => {
    expect(await handOverWorkspace({ intent: 'ask' } as never)).toEqual({ ok: false });
    expect(calls).toEqual([]);
  });

  it('a refused step is sent to /no-access', async () => {
    workspaces.acceptHandOver.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(handOverWorkspace({ intent: 'accept' })).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
  });
});

describe('a new link for an expired invitation takes a place again (AIV-P5-070)', () => {
  beforeEach(() => {
    listed = invitationUntil(new Date(Date.now() - 1000));
    featureLock.mockResolvedValueOnce(atLimit);
  });

  // SAFETY: mutation check: removed reissueLock from manageMember -> this test failed
  it('"Make a new link" is refused at the limit and reissues nothing', async () => {
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', HEAD);
    expect(await manageMember({ error: null, done: 0, link: null }, form)).toEqual({ ...atLimit, done: 0, link: null });
    expect(calls).toEqual([]);
    expect(featureLock).toHaveBeenCalledWith(ctx, 'core.members');
  });

  // AIV-P2-207: a job's hiring-owner invitation is free, so its new link is made at the limit too.
  it("'Copy the link again' for a hiring owner is made at the limit: the role uses no place", async () => {
    listed = invitationUntil(new Date(Date.now() - 1000), 'hiring_owner');
    expect(await copyInviteLinkAgain({ jobId: QA, invitationId: HEAD })).toMatchObject({ ok: true });
    expect(calls).toEqual(['authorize job.invite', `reissue ${HEAD} for ${QA}`]);
    expect(featureLock).not.toHaveBeenCalled();
  });
});
