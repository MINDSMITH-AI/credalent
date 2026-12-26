import { DbQueryError } from '@credalent/db/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { remindAboutScorecard } from './scorecardReminder.ts';

// AIV-P1-312: "Remind me at 17:00". The one-per-scorecard index and the cancelled send are proven against PostgreSQL in
// tests/integration/src/time-offers.test.ts. Synthetic cast (personas.md).
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const ME = 'u-lina';
const fake = vi.hoisted(() => ({
  status: null as string | null,
  outbound: true,
  interview: vi.fn(),
  timeZone: 'Asia/Dubai',
  queueMemberEmail: vi.fn(async (..._call: unknown[]) => true),
}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => ({
    value: await fn({ tx: {}, workspaceId: 'w1', userId: ME, role: 'interviewer' }),
  }),
  getWorkspaces: () => ({ getWorkspace: async () => ({ name: 'Meridian Talent' }) }),
  workspaceTimeZone: async () => fake.timeZone,
}));
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({ getInterview: fake.interview }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => ({ title: 'Senior AI Engineer' }) }) }));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({ getUser: async () => ({ email: 'lina.interviewer@example.com' }) }),
}));
vi.mock('@/server/notifications', () => ({
  statusesByCause: async (_ctx: object, _template: string, [id]: string[]) =>
    new Map(fake.status ? [[id, fake.status]] : []),
  getNotifications: () =>
    fake.outbound
      ? { origin: 'https://credalent.example', notifications: { queueMemberEmail: fake.queueMemberEmail } }
      : null,
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const due = (over: object = {}) => ({
  id: INTERVIEW,
  jobId: 'j-ai',
  interviewerUserId: ME,
  round: 1,
  scheduledAt: new Date('2026-12-07T04:30:00.000Z'),
  status: 'scorecard_due',
  competencyIds: ['c1', 'c2'],
  ...over,
});
const ask = () => remindAboutScorecard({ interviewId: INTERVIEW });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date('2026-12-07T06:00:00.000Z'), toFake: ['Date'] }); // 10:00 in Dubai
  fake.outbound = true;
  fake.status = null;
  fake.timeZone = 'Asia/Dubai';
  fake.interview.mockResolvedValue(due());
});
afterEach(() => void vi.useRealTimers());

describe('Scenario: Remind me about a scorecard', () => {
  it('queues one email to the member who asked, held until 17:00 Gulf time, naming no candidate', async () => {
    expect(await ask()).toEqual({ ok: true });
    expect(fake.queueMemberEmail).toHaveBeenCalledOnce();
    expect(fake.queueMemberEmail.mock.calls[0]?.[2]).toEqual({
      template: 'scorecard-reminder',
      to: 'lina.interviewer@example.com',
      causedBy: INTERVIEW,
      jobId: 'j-ai',
      sender: { name: 'Credalent', shortName: 'Credalent', email: null, workspace: 'Meridian Talent' },
      notBefore: new Date('2026-12-07T13:00:00.000Z'),
      data: {
        jobTitle: 'Senior AI Engineer',
        round: 1,
        scheduledAt: new Date('2026-12-07T04:30:00.000Z'),
        competencies: 2,
        link: `https://credalent.example/app/interviews/${INTERVIEW}`,
      },
    });
  });

  // AIV-P1-449
  it('held until 17:00 in the workspace’s own zone', async () => {
    fake.timeZone = 'Europe/London';
    expect(await ask()).toEqual({ ok: true });
    expect(fake.queueMemberEmail.mock.calls[0]?.[2]).toMatchObject({ notBefore: new Date('2026-12-07T17:00:00.000Z') });
  });

  it('in summer London is an hour ahead of UTC: 17:00 there is 16:00 UTC', async () => {
    vi.setSystemTime(new Date('2026-07-07T06:00:00.000Z'));
    fake.timeZone = 'Europe/London';
    fake.interview.mockResolvedValue(due({ scheduledAt: new Date('2026-07-07T04:30:00.000Z') }));
    expect(await ask()).toEqual({ ok: true });
    expect(fake.queueMemberEmail.mock.calls[0]?.[2]).toMatchObject({ notBefore: new Date('2026-07-07T16:00:00.000Z') });
  });

  it('asking twice answers as asked, at once or while it waits', async () => {
    fake.status = 'queued';
    expect(await ask()).toEqual({ ok: true });
    expect(fake.queueMemberEmail).not.toHaveBeenCalled();
    fake.status = null;
    fake.queueMemberEmail.mockRejectedValueOnce(
      Object.assign(Object.create(DbQueryError.prototype) as object, { constraint: 'message_scorecard_reminder_key' }),
    );
    expect(await ask()).toEqual({ ok: true });
  });
});

it('says so when the member turned email for Interviews off (AIV-P2-182)', async () => {
  fake.queueMemberEmail.mockResolvedValueOnce(false);
  expect(await ask()).toEqual({ ok: false, error: 'muted' });
});

describe('Scenario Outline: No reminder is offered, and the server refuses it', () => {
  afterEach(() => expect(fake.queueMemberEmail).not.toHaveBeenCalled());

  it('it is 17:00', async () => {
    vi.setSystemTime(new Date('2026-12-07T13:00:00.000Z'));
    expect(await ask()).toEqual({ ok: false, error: 'late' });
  });
  // SAFETY: mutation check: answered ok whatever the first reminder's status -> this test failed
  it.each(['sent', 'failed', 'bounced', 'cancelled'])(
    'its one reminder was used (%s), on this day or another',
    async (status) => {
      fake.status = status;
      expect(await ask()).toEqual({ ok: false, error: 'used' });
    },
  );
  it('email is off', async () => {
    fake.outbound = false;
    expect(await ask()).toEqual({ ok: false, error: 'failed' });
  });
  // SAFETY: mutation check: dropped the `interviewerUserId !== ctx.userId` check -> this test failed (an email was queued)
  it("the scorecard is somebody else's, or not one the member can see", async () => {
    fake.interview.mockResolvedValueOnce(due({ interviewerUserId: 'u-other' }));
    await expect(ask()).rejects.toThrow('403');
    fake.interview.mockResolvedValueOnce(null);
    await expect(ask()).rejects.toThrow('404');
  });
  // SAFETY: mutation check: dropped the check of the interview's end -> this test failed (asked for while it ran)
  it('the interview is still running, until its end', async () => {
    vi.setSystemTime(new Date('2026-12-07T05:14:59.000Z'));
    expect(await ask()).toEqual({ ok: false, error: 'running' });
  });
  it.each(['scheduled', 'in_progress', 'completed', 'cancelled'])('the interview is %s', async (status) => {
    fake.interview.mockResolvedValueOnce(due({ status }));
    expect(await ask()).toEqual({ ok: false, error: 'changed' });
  });
});
