import { ForbiddenError, WorkspaceError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddPeopleInput } from '../domain/addPeople.ts';
import { loadAddPeople } from './loadAddPeople.ts';
import { addPeople, previewInvitationEmail } from './memberActions.ts';

// AIV-P2-209: the "Add people" action around the workspaces module's batch: whose jobs may be named, who is already in
// the team, the places, the email or the links, and what is logged. The modules are replaced; the batch itself (one
// transaction, the request key, who may send it) is tests/integration/src/add-people.test.ts. Synthetic cast.

const KEY = '0190d4a2-0000-7000-8000-00000000aaaa';
const QA_JOB = '0190d4a2-0000-7000-8000-000000000900';
const OTHER_WORKSPACE_JOB = '0190d4a2-0000-7000-8000-000000000999';
const GROUP = '0190d4a2-0000-7000-8000-000000000700';
const EXPIRES = new Date('2026-12-08T10:00:00Z');
const WORDS = 'Welcome! Start with the QA job.';
const ctx = { userId: 'u-ayesha', workspaceId: 'w1', role: 'admin', status: 'active', tx: {} };

const state = vi.hoisted(() => ({
  outbound: true,
  seats: { lock: null, used: 4, limit: 10 } as { lock: object | null; used?: number; limit?: number | 'unlimited' },
  forbidden: false,
  queueFails: false,
  replay: false,
  stored: [] as string[],
  queued: [] as { to: string; data: Record<string, unknown> }[],
  claims: [] as unknown[],
  logged: [] as unknown[],
  jobs: [] as Record<string, unknown>[],
  agencyClients: null as { id: string; name: string }[] | null,
}));

const workspaces = {
  authorize: vi.fn(async (_ctx: unknown, _action: string) => {
    if (state.forbidden) throw new ForbiddenError();
  }),
  assertMayInvite: vi.fn(async (_ctx: unknown, _input: unknown) => {
    if (state.forbidden) throw new ForbiddenError();
  }),
  listGroups: async () => [{ id: GROUP, name: 'Dubai technology', memberUserIds: [], clientIds: [], jobIds: [QA_JOB] }],
  // As the module: a send already made answers without tokens; a new one asks `fresh`, then stores each invitation and
  // runs `alongside` for it. A throw anywhere rolls the transaction back, so nothing stays stored.
  inviteMembers: vi.fn(
    async (
      _ctx: unknown,
      input: { emails: string[]; role: string; jobIds: string[]; clientIds: string[]; words: string | null },
      alongside?: (invitation: object, token: string) => Promise<void>,
      fresh?: () => Promise<void>,
    ) => {
      const invitations = input.emails.map((email) => ({
        ...input,
        email,
        expiresAt: EXPIRES,
        id: `i-${email}`,
        invitedBy: ctx.userId,
      }));
      if (state.replay) return invitations.map((invitation) => ({ invitation, token: null }));
      const made = [];
      try {
        await fresh?.();
        for (const invitation of invitations) {
          state.stored.push(invitation.email);
          const token = `w1.token-${invitation.email}`;
          await alongside?.(invitation, token);
          made.push({ invitation, token });
        }
      } catch (error) {
        state.stored.length = 0;
        throw error;
      }
      return made;
    },
  ),
  listMembers: async () => [
    { userId: 'u-ayesha', status: 'active' },
    { userId: 'u-gone', status: 'removed' },
  ],
  listClients: async () => state.agencyClients ?? [],
  getWorkspace: async () => ({ type: state.agencyClients ? 'agency' : 'in_house', name: 'Gulf Talent Partners' }),
  getSettings: async () => ({ invitationDays: 7 }),
};
vi.mock('@/server/workspace', () => ({
  workspaceTimeZone: async () => 'Asia/Dubai',
  getWorkspaces: () => workspaces,
  // As the real one: a refusal inside renders the 403 page.
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => {
    try {
      return { value: await fn(ctx) };
    } catch (error) {
      if (error instanceof ForbiddenError)
        throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
      throw error;
    }
  },
  workspaceAction: () => async () => undefined,
}));
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async (_ctx: unknown, key: string, options: unknown) => {
    state.claims.push([key, options]);
    return state.seats;
  },
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ listJobs: async () => state.jobs }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUsers: async (ids: string[]) =>
      new Map(
        Object.entries({ 'u-ayesha': { email: 'Ayesha@example.com' }, 'u-gone': { email: 'gone@example.com' } }).filter(
          ([id]) => ids.includes(id),
        ),
      ),
  }),
}));
const sender = { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'Gulf' };
const previewEmail = vi.fn(
  async (_ctx: unknown, _template: string, _data: Record<string, unknown>, _sender: unknown) => ({
    subject: 'You are invited',
    html: '<p>email</p>',
    text: 'email',
  }),
);
const built = {
  origin: 'https://credalent.example',
  notifications: {
    queueEmail: async (_ctx: unknown, message: { to: string; data: Record<string, unknown> }) => {
      if (state.queueFails && message.to === 'bilal@example.com')
        throw new Error(`could not queue the email to ${message.to}: ${String(message.data.words)}`);
      state.queued.push(message);
    },
  },
  previewEmail,
};
vi.mock('@/server/notifications', () => ({
  outboundOn: () => state.outbound,
  getNotifications: () => (state.outbound ? built : null),
  getEmailPreview: () => built,
  senderFor: async () => sender,
}));
vi.mock('@/server/oauth', () => ({ getOAuth: () => ({}) }));
vi.mock('@/server/outlook', () => ({ getOutlook: () => ({}) }));
vi.mock('@/server/teams', () => ({ getTeams: () => ({}) }));
vi.mock('@/server/operator', () => ({ getAudit: () => ({}) }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@credalent/observability', () => ({ log: { error: (...args: unknown[]) => state.logged.push(args) } }));

const two = (changes: Partial<AddPeopleInput> = {}): AddPeopleInput => ({
  emails: ['hana@example.com', 'bilal@example.com'],
  role: 'recruiter',
  jobIds: [],
  clientIds: [],
  groupId: null,
  words: WORDS,
  requestKey: KEY,
  ...changes,
});

beforeEach(() => {
  state.agencyClients = null;
  state.jobs = [{ id: QA_JOB, title: 'QA Automation Engineer', stage: 'intake', clientId: null }];
  vi.clearAllMocks();
  Object.assign(state, {
    outbound: true,
    seats: { lock: null, used: 4, limit: 10 },
    forbidden: false,
    queueFails: false,
    replay: false,
  });
  for (const list of [state.stored, state.queued, state.claims, state.logged]) list.length = 0;
});

describe('Scenario: Two recruiters', () => {
  it('each gets one email with their own link and her words, and the page gets no link', async () => {
    const result = await addPeople(two());
    expect(result).toEqual({
      ok: true,
      again: false,
      people: [
        { email: 'hana@example.com', expiresAt: EXPIRES.toISOString(), path: null },
        { email: 'bilal@example.com', expiresAt: EXPIRES.toISOString(), path: null },
      ],
    });
    expect(state.queued.map((message) => [message.to, message.data.link, message.data.words])).toEqual([
      ['hana@example.com', 'https://credalent.example/invite?token=w1.token-hana%40example.com', WORDS],
      ['bilal@example.com', 'https://credalent.example/invite?token=w1.token-bilal%40example.com', WORDS],
    ]);
    // The place is claimed once for the batch, after the module says who may invite.
    expect(workspaces.assertMayInvite).toHaveBeenCalledWith(ctx, expect.objectContaining({ groupId: null }));
    expect(state.claims).toEqual([['core.members', { claim: true }]]);
    expect(workspaces.inviteMembers.mock.calls[0]?.[1]).toMatchObject({ title: null, words: WORDS, requestKey: KEY });
  });

  it('no words leaves the key out of the email, and the workspace and inviter never come from the input', async () => {
    await addPeople(two({ words: '   ' }));
    expect(state.queued.every((message) => !('words' in message.data))).toBe(true);
    expect(workspaces.inviteMembers.mock.calls[0]?.[1]).toMatchObject({ words: null });
    expect(await addPeople({ ...two(), invitedBy: 'u-other' } as never)).toEqual({ ok: false, error: 'input' });
  });
});

describe('into a group (AIV-P2-216)', () => {
  it('the email to a recruiter names the group they join, in the send and in its preview', async () => {
    await addPeople(two({ groupId: GROUP }));
    expect(state.queued.map((message) => message.data.scope)).toEqual(Array(2).fill('the group Dubai technology'));
    await previewInvitationEmail(two({ groupId: GROUP }));
    expect(previewEmail.mock.calls.at(-1)?.[2]).toMatchObject({ scope: 'the group Dubai technology' });
  });
});

describe('Scenario: Hiring owners need jobs and are free', () => {
  it('with no job nothing is sent and she is asked to choose the jobs', async () => {
    expect(await addPeople(two({ role: 'hiring_owner' }))).toEqual({ ok: false, error: 'jobsRequired' });
    expect(workspaces.inviteMembers).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: made assertRoomFor claim the limit for every role (removed `if (!recruits(role)) return;`)
  // -> this test failed (the hiring owners were refused with quota_reached)
  it('at the limit hiring owners and interviewers are still invited: no place is asked for', async () => {
    state.seats = { lock: { error: 'quota_reached', feature: 'core.members' }, used: 10, limit: 10 };
    for (const role of ['hiring_owner', 'interviewer'] as const) {
      const result = await addPeople(two({ role, jobIds: [QA_JOB] }));
      expect(result.ok).toBe(true);
    }
    expect(state.claims).toEqual([]);
    expect(state.queued.map((message) => message.data.scope)).toContain('QA Automation Engineer');
  });
});

describe('Scenario: Not enough places', () => {
  // SAFETY: mutation check: removed the `used + emails.length > limit` refusal from assertRoomFor -> this test failed
  // (both recruiters were stored and emailed with 9 of 10 places used)
  it("9 of 10 used and 2 recruiters: refused in the lock's shape, with nothing created", async () => {
    state.seats = { lock: null, used: 9, limit: 10 };
    expect(await addPeople(two())).toEqual({ ok: false, error: 'quota_reached', feature: 'core.members' });
    expect(state.stored).toEqual([]);
    expect(state.queued).toEqual([]);
  });

  // SAFETY: mutation check: removed `if (lock) throw new AddRefused(...)` from assertRoomFor -> this test failed (with no
  // plan the recruiter was stored and emailed)
  it('one recruiter still fits, and a full or missing plan answers its own lock', async () => {
    state.seats = { lock: null, used: 9, limit: 10 };
    expect((await addPeople(two({ emails: ['hana@example.com'] }))).ok).toBe(true);
    state.seats = { lock: { error: 'quota_reached', feature: 'core.members' }, used: 10, limit: 10 };
    expect(await addPeople(two({ emails: ['omar@example.com'] }))).toEqual({
      ok: false,
      error: 'quota_reached',
      feature: 'core.members',
    });
    state.seats = { lock: { error: 'feature_not_in_plan', feature: 'core.members' } };
    expect(await addPeople(two({ emails: ['omar@example.com'] }))).toEqual({
      ok: false,
      error: 'feature_not_in_plan',
      feature: 'core.members',
    });
    expect(state.stored).toEqual([]);
  });

  it('where nothing is limited (the pilot) twenty recruiters pass', async () => {
    state.seats = { lock: null };
    const emails = Array.from({ length: 20 }, (_, n) => `person${n}@example.com`);
    expect((await addPeople(two({ emails }))).ok).toBe(true);
    expect(state.stored).toHaveLength(20);
  });
});

describe('Scenario Outline: A problem address sends nothing', () => {
  it.each([
    ['an incomplete email', ['hana@example.com', 'bilal@']],
    ['the same address twice', ['hana@example.com', 'Hana@example.com']],
    ['a 21st address', Array.from({ length: 21 }, (_, n) => `person${n}@example.com`)],
  ])('%s: refused before the workspace is opened', async (_case, emails) => {
    expect(await addPeople(two({ emails }))).toEqual({ ok: false, error: 'input' });
    expect(workspaces.authorize).not.toHaveBeenCalled();
    expect(workspaces.inviteMembers).not.toHaveBeenCalled();
  });

  it('someone already an active member is named, and nobody is invited; a removed member can be invited again', async () => {
    const result = await addPeople(two({ emails: ['hana@example.com', 'ayesha@example.com'] }));
    expect(result).toEqual({ ok: false, error: 'onTeam', onTeam: ['ayesha@example.com'] });
    expect(state.stored).toEqual([]);
    expect(state.queued).toEqual([]);
    expect((await addPeople(two({ emails: ['gone@example.com'] }))).ok).toBe(true);
  });
});

describe('Scenario: Refused', () => {
  // SAFETY: mutation check: removed `await assertOwnJobs(ctx, input.jobIds)` from addPeople -> this test failed (two
  // invitations naming the other workspace's job were stored and emailed)
  it('an admin naming a job of another workspace is refused and nothing is created', async () => {
    const result = await addPeople(two({ role: 'interviewer', jobIds: [QA_JOB, OTHER_WORKSPACE_JOB] }));
    expect(result).toEqual({ ok: false, error: 'jobsRequired' });
    expect(workspaces.inviteMembers).not.toHaveBeenCalled();
    expect(state.stored).toEqual([]);
    expect(state.queued).toEqual([]);
  });

  // SAFETY: mutation check: removed refusedToNoAccess from addPeople's catch -> this test failed (the 403 digest was
  // rethrown, not the redirect to /no-access)
  it('a recruiter, hiring owner or interviewer gets the 403 page, before any job, member or place is read', async () => {
    state.forbidden = true;
    await expect(addPeople(two())).rejects.toThrow('NEXT_REDIRECT');
    expect(workspaces.inviteMembers).not.toHaveBeenCalled();
    expect(state.claims).toEqual([]);
    await expect(previewInvitationEmail(two())).rejects.toThrow('NEXT_REDIRECT');
    expect(previewEmail).not.toHaveBeenCalled();
    await expect(loadAddPeople(ctx as never)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Scenario: Send twice', () => {
  it('a send already made answers its people with no link, and says so', async () => {
    state.replay = true;
    state.outbound = false;
    state.seats = { lock: { error: 'quota_reached', feature: 'core.members' }, used: 10, limit: 10 };
    const result = await addPeople(two());
    expect(result).toMatchObject({ ok: true, again: true });
    expect(result.ok && result.people.map((person) => person.path)).toEqual([null, null]);
    expect(state.queued).toEqual([]);
  });
});

describe('Scenario: Email off or failing', () => {
  it('with outbound email off each link is returned once to copy and nothing is queued', async () => {
    state.outbound = false;
    const result = await addPeople(two());
    expect(result.ok && result.people.map((person) => person.path)).toEqual([
      '/invite?token=w1.token-hana%40example.com',
      '/invite?token=w1.token-bilal%40example.com',
    ]);
    expect(state.queued).toEqual([]);
    expect(workspaces.inviteMembers.mock.calls[0]?.[2]).toBeUndefined();
  });

  // SAFETY: mutation check: logged error.message in logFailure -> this test failed (the address and her words were logged)
  it('if queuing an email fails nobody is invited, and the log holds no address and no word of hers', async () => {
    state.queueFails = true;
    expect(await addPeople(two())).toEqual({ ok: false, error: 'failed' });
    expect(state.stored).toEqual([]);
    expect(state.logged).toEqual([[{ area: 'members-add', 'error.type': 'Error' }, 'members change failed']]);
    expect(JSON.stringify(state.logged)).not.toMatch(/example\.com|Welcome/);
  });

  it('a refusal from the module that is not about jobs reads as a failure', async () => {
    workspaces.inviteMembers.mockRejectedValueOnce(new WorkspaceError('client_not_found'));
    expect(await addPeople(two())).toEqual({ ok: false, error: 'failed' });
  });
});

describe('"See the email"', () => {
  it('renders the real template with the inviter, the role, the jobs and the words, and stores nothing', async () => {
    const email = await previewInvitationEmail(two({ role: 'hiring_owner', jobIds: [QA_JOB] }));
    expect(email).toEqual({ subject: 'You are invited', html: '<p>email</p>', text: 'email' });
    const [, template, data, from] = previewEmail.mock.calls[0] ?? [];
    expect(template).toBe('member-invitation');
    expect(data).toMatchObject({
      role: 'hiring_owner',
      scope: 'QA Automation Engineer',
      words: WORDS,
      link: 'https://credalent.example/invite',
    });
    expect(from).toBe(sender);
    expect(workspaces.inviteMembers).not.toHaveBeenCalled();
    expect(state.queued).toEqual([]);
  });

  it('is null where no email leaves, for a bad input, and for a job of another workspace', async () => {
    expect(await previewInvitationEmail(two({ emails: [] }))).toBeNull();
    expect(await previewInvitationEmail(two({ role: 'interviewer', jobIds: [OTHER_WORKSPACE_JOB] }))).toBeNull();
    state.outbound = false;
    expect(await previewInvitationEmail(two())).toBeNull();
    expect(previewEmail).not.toHaveBeenCalled();
  });
});

describe("the page's data", () => {
  it("holds the jobs, the days a link works, the places and the active members' addresses, lower-case", async () => {
    expect(await loadAddPeople(ctx as never)).toEqual({
      jobs: [{ value: QA_JOB, label: 'QA Automation Engineer' }],
      clients: null,
      days: 7,
      places: { used: 4, limit: 10 },
      leads: false,
      groups: [
        {
          value: GROUP,
          label: 'Dubai technology',
          openJobs: 1,
          jobs: [{ value: QA_JOB, label: 'QA Automation Engineer' }],
          clients: null,
        },
      ],
      onTeam: ['ayesha@example.com'],
    });
    state.seats = { lock: null };
    expect((await loadAddPeople(ctx as never)).places).toBeNull();
  });

  // SAFETY: mutation check: `onTeam: await teamEmails(ctx)` for everyone -> this test failed
  it("a group's leader is given no colleague's address (AIV-P2-216)", async () => {
    const data = await loadAddPeople({ ...ctx, role: 'recruiter' } as never);
    expect(data).toMatchObject({ leads: true, onTeam: [] });
    expect(workspaces.authorize).not.toHaveBeenCalled();
    // A job they may only look at is not offered for an interviewer: the server would refuse it.
    const looks = await loadAddPeople({ ...ctx, role: 'recruiter', reach: { lookJobIds: [QA_JOB] } } as never);
    expect(looks.groups[0]?.jobs).toEqual([]);
  });
});

const job = (id: string, title: string, more: object = {}) => ({
  id,
  title,
  stage: 'intake',
  clientId: null,
  location: null,
  createdAt: new Date('2026-12-01T06:00:00Z'),
  ...more,
});

describe('AIV-P1-778 F35: Add people offers the right jobs', () => {
  it('leaves out a closed job and tells two open jobs of one title apart', async () => {
    state.jobs = [
      job('j1', 'Data Engineer', { location: 'Dubai' }),
      job('j2', 'Data engineer', { createdAt: new Date('2026-12-09T10:30:00Z') }),
      job('j3', 'Product Designer', { stage: 'closed' }),
      job('j4', 'QA Automation Engineer'),
    ];
    expect((await loadAddPeople(ctx as never)).jobs.map((j) => j.label)).toEqual([
      'Data Engineer (Dubai · added 1 December 2026, 10:00 Gulf time)',
      'Data engineer (added 9 December 2026, 14:30 Gulf time)',
      'QA Automation Engineer',
    ]);
  });

  it('names the client of an agency’s same-titled job', async () => {
    state.agencyClients = [{ id: 'c1', name: 'Demo Payments' }];
    state.jobs = [job('j1', 'Data Engineer', { clientId: 'c1' }), job('j2', 'Data Engineer')];
    expect((await loadAddPeople(ctx as never)).jobs.map((j) => j.label)).toEqual([
      'Data Engineer (Demo Payments · added 1 December 2026, 10:00 Gulf time)',
      'Data Engineer (added 1 December 2026, 10:00 Gulf time)',
    ]);
  });
});
