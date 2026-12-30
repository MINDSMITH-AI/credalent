import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceError } from '@credalent/workspaces';
import type { ZodType } from 'zod';
import { initialManageState } from '../domain/members.ts';
import { copyInviteLinkAgain, handOverWorkspace, inviteToJob, manageMember, stopOwnerChange } from './memberActions.ts';

// The members' and invitations' actions. A person's removal and sign-out are removeMember.test.ts; the database side is
// tests/integration/src/team-person.test.ts and workspaces.test.ts. Synthetic cast.

const HEAD = '0190d4a2-0000-7000-8000-0000000052bb'; // Head of Engineering, hiring owner of Senior AI Engineer
const calls: string[] = [];
const ctx = { userId: 'admin', workspaceId: 'w1', role: 'admin', status: 'active', tx: {} };
const jobs = {
  listJobs: vi.fn(async () => []),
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
  // As the module: `told` runs in the stop's transaction with the two operators' ids, before its audit entries.
  stopOwnerChange: vi.fn(async (_ctx: unknown, told?: (change: object) => Promise<void>) => {
    calls.push('stop');
    await told?.({ askedBy: 'pia', agreedBy: 'theo' });
  }),
  getWorkspace: vi.fn(async () => ({ name: 'Meridian Talent' })),
  inviteToJob: vi.fn(async (_ctx: unknown, input: { jobId: string }, alongside?: unknown) => {
    calls.push(`invite owner ${input.jobId} ${alongside ? 'with email' : 'link only'}`);
    if (alongside) await (alongside as (sent: unknown, token: string) => Promise<void>)({}, TOKEN);
    return { invitation: { email: 'huda@example.com', expiresAt: EXPIRES }, token: TOKEN };
  }),
  listInvitations: vi.fn(async () => listed),
  listJobInvitations: vi.fn(async () => listed),
  // As the module: `alongside` (the email) runs with the new token, before its audit entry.
  reissueInvitationLink: vi.fn(
    async (
      _ctx: unknown,
      invitationId: string,
      jobId?: string,
      alongside?: (sent: unknown, token: string) => Promise<void>,
    ) => {
      calls.push(`reissue ${invitationId}${jobId ? ` for ${jobId}` : ''}`);
      const invitation = reissued ?? { email: 'hassan@example.com', expiresAt: EXPIRES };
      await alongside?.(invitation, TOKEN);
      return { invitation, token: TOKEN };
    },
  ),
};
const EXPIRES = new Date('2026-12-07T09:00:00Z');
const QA = '0190d4a2-0000-7000-9000-000000001281'; // Senior QA Automation Engineer (E2E run 6 Dec)
const TOKEN = '0190d4a2-0000-7000-8000-000000000001.secret+token';
let outbound = false;
// The invitation the module answers a reissue with; null for a plain one.
let reissued: object | null = null;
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
const queued: { ctx: unknown; email: { template: string; to: string; data: { link: string; words?: string } } }[] = [];
let notifications: object | null = null;
vi.mock('@/server/notifications', () => ({
  getNotifications: () => notifications,
  outboundOn: () => outbound,
  senderFor: async () => null,
}));
// The two operators' work addresses, by their ids (AIV-P2-205); `gone` has no account any more.
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async (id: string) => (id === 'gone' ? null : { id, email: `${id}.platform@example.com` }),
  }),
}));
const operatorEmails: { tx: unknown; email: { template: string; to: string; data: object } }[] = [];
vi.mock('@credalent/notifications/composition', () => ({
  queueOperatorEmail: async (_notifications: unknown, tx: unknown, email: (typeof operatorEmails)[number]['email']) =>
    void operatorEmails.push({ tx, email }),
}));
vi.mock('@/server/oauth', () => ({
  getOAuth: () => ({
    revokeGrantsOf: async (userId: string) => {
      calls.push(`revoke ${userId}`);
      return ['grant-claude'];
    },
  }),
}));
vi.mock('@/server/operator', () => ({
  getAudit: () => ({
    record: async (_as: unknown, entry: { action: string; note: string; after: { grantId: string } }) =>
      void calls.push(`${entry.action} ${entry.note} ${entry.after.grantId}`),
  }),
}));
vi.mock('@/server/outlook', () => ({
  getOutlook: () => ({
    endOutlookConnection: async (_ctx: unknown, userId: string, reason: string) =>
      void calls.push(`outlook ${userId} ${reason}`),
  }),
}));
vi.mock('@/server/teams', () => ({
  getTeams: () => ({
    endTeamsConnection: async (_ctx: unknown, userId: string, reason: string) =>
      void calls.push(`teams ${userId} ${reason}`),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
const logged: unknown[] = [];
vi.mock('@credalent/observability', () => ({ log: { error: (...args: unknown[]) => logged.push(args) } }));

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  listed = invitationUntil(new Date(Date.now() + 86_400_000));
  featureLock.mockReset();
  logged.length = 0;
  refused = false;
  reissued = null;
  takesPlaceAsked = false;
  notifications = null;
  queued.length = 0;
  operatorEmails.length = 0;
});

// AIV-P1-205: with outbound email off a new link is returned once ("Add people" is addPeople.test.ts).
describe('Scenario: Creating an invitation shows a single-use link once', () => {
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

const emailOn = () => {
  outbound = true;
  notifications = {
    origin: 'https://app.credalent.example',
    notifications: { queueEmail: async (within: unknown, email: never) => void queued.push({ ctx: within, email }) },
  };
};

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
    words: 'Welcome! Start with the QA job.',
    invitedBy: 'admin',
  };

  // SAFETY: mutation check: passed no `alongside` to reissueInvitationLink in the reissue -> this test failed (nothing queued)
  it('outbound on: the new link is emailed in the same transaction and never shown, whoever sent the first one', async () => {
    emailOn();
    reissued = sent;
    expect(await sendAgain()).toEqual({ error: null, done: 1, link: null });
    // Handed to the module, which queues it before its audit entry (AGENTS.md 3.6).
    expect(workspaces.reissueInvitationLink.mock.calls[0]?.[3]).toBeTypeOf('function');
    expect(queued).toHaveLength(1);
    expect(queued[0]?.ctx).toEqual({ tx: ctx.tx, workspaceId: 'w1' });
    expect(queued[0]?.email).toMatchObject({ template: 'member-invitation', to: 'hassan@example.com', causedBy: HEAD });
    expect(queued[0]?.email.data.link).toBe(
      `https://app.credalent.example/invite?${new URLSearchParams({ token: TOKEN })}`,
    );
    expect(queued[0]?.email.data.words).toBe(sent.words);
  });

  // SAFETY: mutation check: dropped `invitation.invitedBy === ctx.userId` from queueInvitationEmail -> this test failed
  // (the first inviter's words left under the second admin's name)
  it('sent again by another admin: the first inviter’s words are left out, as the email signs them with its sender', async () => {
    emailOn();
    reissued = { ...sent, invitedBy: 'another-admin' };
    expect(await sendAgain()).toEqual({ error: null, done: 1, link: null });
    expect(queued).toHaveLength(1);
    expect(queued[0]?.email.data).not.toHaveProperty('words');
  });

  it('outbound on but email cannot be queued: the change fails as a whole, and no link is handed out', async () => {
    outbound = true;
    reissued = sent;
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
  it('a failed new link logs neither, even when the error repeats them', async () => {
    outbound = false;
    workspaces.reissueInvitationLink.mockRejectedValueOnce(new Error(`no row for hassan@example.com ${TOKEN}`));
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', HEAD);
    expect((await manageMember(initialManageState, form)).error).toBe('failed');
    expect(logged).toHaveLength(1);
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
  // SAFETY: mutation check: removed refusedToNoAccess from manageMember's catch -> this test failed (the 403 digest was
  // rethrown); addPeople's is addPeople.test.ts
  it('manageMember redirects to /no-access and changes nothing', async () => {
    refused = true;
    const form = new FormData();
    form.set('intent', 'revoke');
    form.set('invitationId', HEAD);
    await expect(manageMember(initialManageState, form)).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
    expect(calls).toEqual([]);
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
  // AIV-P2-212: the owner, oneself and someone who is not in this workspace are refused alike.
  // SAFETY: mutation check: removed the not_found half of manageMember's mapping -> the not_found row failed ("failed")
  it.each(['forbidden', 'not_found'] as const)('%s from the module is the 403 page', async (code) => {
    workspaces.changeRole.mockRejectedValueOnce(new WorkspaceError(code));
    await expect(role()).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access') });
  });

  // SAFETY: mutation check: dropped the changeRole call -> this test failed (the role was never changed)
  it('authorises the admin, then changes the role of the member named, in the workspace the server holds', async () => {
    expect(await role()).toEqual({ error: null, done: 1, link: null });
    expect(calls).toEqual(['authorize member.invite', `role ${HEAD} recruiter`]);
    expect(workspaces.changeRole).toHaveBeenCalledWith(
      { workspaceId: 'w1', actorUserId: 'admin', targetUserId: HEAD, role: 'recruiter' },
      expect.any(Function),
    );
  });

  // SAFETY: mutation check: called only endTeamsConnection after the change, as before -> both rows failed (their
  // ChatGPT and Claude grants still worked)
  it.each(['hiring_owner', 'interviewer'])(
    'a new %s loses their ChatGPT, Claude (ADR-029 point 9) and Microsoft Teams (AIV-P1-198) connections, after the change',
    async (to) => {
      await role(to);
      expect(calls.slice(1)).toEqual([
        `role ${HEAD} ${to}`,
        `revoke ${HEAD}`,
        `teams ${HEAD} role_changed`,
        `outlook ${HEAD} role_changed`,
        'connector.grant_revoked role_changed grant-claude',
      ]);
    },
  );

  it('a new admin or recruiter keeps them', async () => {
    await role('admin');
    expect(calls.at(-1)).toBe(`role ${HEAD} admin`);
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
  beforeEach(() => featureLock.mockResolvedValue(atLimit));

  it('a hiring owner or guest interviewer invited to one job is free too', async () => {
    const input = { jobId: QA, name: 'Huda Client', email: 'huda@example.com', reason: 'Signs off the hire' };
    for (const as of ['hiring_owner', 'interviewer'] as const)
      expect(await inviteToJob({ ...input, role: as })).toMatchObject({ ok: true });
    expect(featureLock).not.toHaveBeenCalled();
  });
});

describe('a role change the module refuses with a reason', () => {
  // SAFETY: mutation check: removed the undo_open mapping from manageMember -> this test failed ("failed")
  it('undo_open is shown as undoOpen, and nothing else changes', async () => {
    workspaces.changeRole.mockRejectedValueOnce(new WorkspaceError('undo_open'));
    expect(await role()).toEqual({ error: 'undoOpen', done: 0, link: null });
  });
});

// SAFETY: mutation check: made placeLock ask the limit for every role -> "a change to a free role never asks the limit"
// and "'Copy the link again' for a hiring owner" failed (refused)
// SAFETY: mutation check: made placeLock answer null for every role -> "at the limit the change is refused", "an ended
// link takes a place again" and '"Make a new link" is refused at the limit' failed (changed, or a new link made)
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

// AIV-P2-205: the owner whom two operators agreed to replace stops the change. Who may is the module's rule, under its
// lock (tests/integration/src/company-owner-change.test.ts).
describe('Scenario: The owner stops it', () => {
  it('"Stop this change" stops it and tells both operators in the same transaction, naming only the workspace', async () => {
    notifications = { notifications: {}, origin: 'https://app.credalent.example' };
    expect(await stopOwnerChange()).toEqual({ ok: true });
    expect(calls).toEqual(['authorize owner.hand_over', 'stop']);
    expect(operatorEmails).toEqual(
      ['pia', 'theo'].map((id) => ({
        tx: ctx.tx,
        email: {
          template: 'owner-change-stopped',
          to: `${id}.platform@example.com`,
          causedBy: 'w1',
          sender: { name: 'Credalent', shortName: 'Credalent', email: null, workspace: 'Meridian Talent' },
          data: { link: 'https://app.credalent.example/ops/workspaces/w1/people' },
        },
      })),
    );
  });

  it('where no email leaves, or an operator has left, the stop still stands', async () => {
    expect(await stopOwnerChange()).toEqual({ ok: true });
    expect(operatorEmails).toEqual([]);
    notifications = { notifications: {}, origin: 'https://app.credalent.example' };
    workspaces.stopOwnerChange.mockImplementationOnce(async (_ctx, told) =>
      told?.({ askedBy: 'gone', agreedBy: 'theo' }),
    );
    expect(await stopOwnerChange()).toEqual({ ok: true });
    expect(operatorEmails.map((e) => e.email.to)).toEqual(['theo.platform@example.com']);
  });

  // SAFETY: mutation check: removed `refusedToNoAccess(error)` from stopOwnerChange -> this test failed (the refusal
  // was answered `{ ok: false }`, a save that failed, where the 403 page was expected)
  it('someone the module refuses is sent to /no-access, and nobody is written to', async () => {
    notifications = { notifications: {}, origin: 'https://app.credalent.example' };
    workspaces.stopOwnerChange.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(stopOwnerChange()).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
    expect(operatorEmails).toEqual([]);
  });
});
