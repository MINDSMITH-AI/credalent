import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceContext } from '@credalent/workspaces';
import { WorkspaceError } from '@credalent/workspaces';
import type { PersonWork } from './openWork.ts';
import { removeFromTeam } from './personActions.ts';
import { removeMember } from './removeMember.ts';

// The steps and order of a removal (AIV-P2-060, AIV-P1-225, AIV-P1-198, AIV-P2-213). What each stores, that all of it is
// one transaction and who may be given what are tests/integration/src/team-person.test.ts. Synthetic cast.
const HEAD = '0190d4a2-0000-7000-8000-0000000052bb'; // Head of Engineering, hiring owner of Senior AI Engineer
const YARA = '0190d4a2-0000-7000-8000-0000000052cc';
const ITEM = '0190d4a2-0000-7000-9000-0000000052dd';
const calls: string[] = [];
const ctx = { userId: 'admin', workspaceId: 'w1', role: 'admin', status: 'active', tx: {} };
const h = vi.hoisted(() => ({ work: [] as unknown[], granted: false, hold: null as Error | null }));

vi.mock('server-only', () => ({}));
vi.mock('./teamRules.ts', () => ({ groupCovers: () => false }));
vi.mock('./openWork.ts', () => ({ openWorkOf: async () => h.work }));
vi.mock('@/features/interviews/index.ts', () => ({
  queueInterviewerEmail: async (_ctx: unknown, id: string) => void calls.push(`email ${id}`),
}));
vi.mock('@/features/rubric/server.ts', () => ({ queueApprovalRequest: async () => void calls.push('guide email') }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    listJobs: async () => [
      { id: 'sae', hiringOwnerUserId: HEAD },
      { id: 'spd', hiringOwnerUserId: 'design-director' },
      { id: 'pm', hiringOwnerUserId: null },
    ],
    listRubricVersions: async () => [{ status: 'awaiting_approval' }],
    changeHiringOwner: async (
      _ctx: unknown,
      jobId: string,
      owner: string | null,
      options?: { alongside?: () => Promise<void> },
    ) => {
      calls.push(`owner ${jobId} ${owner}`);
      await options?.alongside?.();
    },
  }),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    handOverInterview: async (_ctx: unknown, id: string, who: { to: string }, alongside: () => Promise<void>) => {
      calls.push(`interview ${id} ${who.to}`);
      await alongside();
    },
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    handOverRequest: async (_ctx: unknown, id: string, _who: unknown, alongside: () => Promise<void>) => {
      calls.push(`request ${id}`);
      await alongside();
    },
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () => ({
    notifications: {
      handOverRequestEmail: async (_scope: unknown, input: { causedBy: string; sender: string }) =>
        void calls.push(`reminders of ${input.causedBy} from ${input.sender}`),
    },
  }),
  senderFor: async (_ctx: unknown, userId: string) => userId,
}));
vi.mock('@/server/support', () => ({ getSupport: () => ({}) }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({}) }));
const revokeGrantsOf = vi.hoisted(() => vi.fn());
const record = vi.hoisted(() => vi.fn());
vi.mock('@/server/oauth', () => ({ getOAuth: () => ({ revokeGrantsOf }) }));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record }) }));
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
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({
    authorize: async () => undefined,
    holdPerson: async () => {
      calls.push('hold');
      if (h.hold) throw h.hold;
    },
    whoMayHold: async () => () => true,
    whoMayInterview: async () => () => h.granted,
    grantJobAccess: async (_ctx: unknown, input: { userId: string; jobId: string }) =>
      void calls.push(`grant ${input.jobId} ${input.userId}`),
    removeMember: async (_ctx: unknown, userId: string) => void calls.push(`remove ${userId}`),
  }),
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@credalent/observability', () => ({ log: { error: () => undefined } }));

beforeEach(() => {
  calls.length = 0;
  Object.assign(h, { work: [], granted: false, hold: null });
  record.mockReset().mockImplementation(async () => void calls.push('audit'));
  revokeGrantsOf.mockReset().mockImplementation(async () => {
    calls.push('revoke grants');
    return ['grant-claude', 'grant-chatgpt'];
  });
});

const run = (give: Parameters<typeof removeMember>[1]['give'] = []) =>
  removeMember(ctx as unknown as WorkspaceContext, { userId: HEAD, give });

describe('Scenario: A removed hiring owner is not emailed', () => {
  // SAFETY: mutation check: dropped the changeHiringOwner loop from removeMember -> this test failed
  it('the person is held first; the closed jobs they own lose their hiring owner before the removal, no other job changes', async () => {
    await run();
    expect(calls).toEqual([
      'hold',
      'owner sae null',
      'revoke grants',
      `teams ${HEAD} membership_ended`,
      `outlook ${HEAD} membership_ended`,
      'audit',
      'audit',
      `remove ${HEAD}`,
    ]);
  });
});

describe('Scenario: Removing a member cuts their connections', () => {
  it('ends their Microsoft Teams connection in the removal transaction, before the removal (AIV-P1-198)', async () => {
    await run();
    expect(calls.slice(-5)).toEqual([
      `teams ${HEAD} membership_ended`,
      `outlook ${HEAD} membership_ended`,
      'audit',
      'audit',
      `remove ${HEAD}`,
    ]);
  });

  // SAFETY: mutation check: dropped the audit loop from endConnections -> this test failed
  it('revokes every grant of theirs in the removal transaction, each audited with the reason membership_ended', async () => {
    await run();
    expect(revokeGrantsOf).toHaveBeenCalledWith(HEAD, ctx);
    for (const grantId of ['grant-claude', 'grant-chatgpt'])
      expect(record).toHaveBeenCalledWith(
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

const work = (kind: PersonWork['kind']): PersonWork => ({
  kind,
  id: ITEM,
  label: 'Synthetic',
  not: [],
  job: { jobId: 'sae', clientId: null },
});

describe('Scenario: Hand over and remove', () => {
  it('a job’s new hiring owner is emailed the scoring guide that waits for approval, as the job header does', async () => {
    h.work = [work('job')];
    await run([{ kind: 'job', id: ITEM, to: YARA }]);
    expect(calls.slice(0, 3)).toEqual(['hold', `owner ${ITEM} ${YARA}`, 'guide email']);
  });

  it('an interview’s job is granted first when they do not have it, then they are emailed', async () => {
    h.work = [work('interview')];
    await run([{ kind: 'interview', id: ITEM, to: YARA }]);
    expect(calls.slice(1, 4)).toEqual([`grant sae ${YARA}`, `interview ${ITEM} ${YARA}`, `email ${ITEM}`]);
    calls.length = 0;
    h.granted = true;
    await run([{ kind: 'interview', id: ITEM, to: YARA }]);
    expect(calls[1]).toBe(`interview ${ITEM} ${YARA}`);
  });
});

it('an evidence request’s reminders come from its new holder', async () => {
  h.work = [work('evidence_request')];
  await run([{ kind: 'evidence_request', id: ITEM, to: YARA }]);
  expect(calls.slice(1, 3)).toEqual([`request ${ITEM}`, `reminders of ${ITEM} from ${YARA}`]);
});

describe('the action’s answers', () => {
  it.each(['forbidden', 'not_found'] as const)('%s is the 403 page, before anything is read', async (code) => {
    h.hold = new WorkspaceError(code);
    await expect(removeFromTeam({ userId: HEAD, give: [] })).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT;replace;/no-access'),
    });
    expect(calls).toEqual(['hold']);
  });

  it('an old owner who can still undo the hand-over is said in words; a malformed call removes nobody', async () => {
    h.hold = new WorkspaceError('undo_open');
    expect(await removeFromTeam({ userId: HEAD, give: [] })).toEqual({ ok: false, error: 'undoOpen' });
    calls.length = 0;
    expect(await removeFromTeam({ userId: 'head', give: [] })).toEqual({ ok: false, error: 'failed' });
    expect(calls).toEqual([]);
  });
});
