import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queueInterviewerEmail } from './interviewerEmail.ts';

// AIV-P2-091: what the interviewer's email carries. The template, its calendar file and the sealing are proven in
// modules/notifications; the send through ACS in tests/integration/src/notifications.test.ts. Synthetic cast.
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const fake = vi.hoisted(() => ({
  // oxlint-disable-next-line typescript/no-explicit-any -- the test reads the queued email's fields
  queueMemberEmail: vi.fn(async (..._call: any[]) => true),
  outbound: true,
  timesMoved: 0,
  scheduledAt: new Date('2099-12-03T07:00:00Z'),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    getInterview: async () => ({
      id: INTERVIEW,
      jobId: 'j-ai',
      candidateId: 'c-sara',
      round: 2,
      roundName: 'Round 2, evidence defence',
      interviewerUserId: 'u-hassan',
      scheduledAt: fake.scheduledAt,
      timesMoved: fake.timesMoved,
    }),
  }),
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: async () => ({ id: 'j-ai', title: 'Senior AI Engineer' }) }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async () => ({ displayName: 'Hassan Barakat', email: 'hassan.barakat@example.com' }),
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound
      ? { notifications: { queueMemberEmail: fake.queueMemberEmail }, origin: 'https://credalent.example' }
      : null,
  senderFor: async () => ({
    name: 'Ayesha Perera',
    shortName: 'Ayesha',
    email: 'ayesha.perera@example.com',
    workspace: 'Meridian Talent',
  }),
}));

const ctx = { tx: {}, workspaceId: 'w1', userId: 'u-ayesha', role: 'recruiter' } as never;
beforeEach(() => {
  vi.clearAllMocks();
  fake.outbound = true;
  fake.timesMoved = 0;
  fake.scheduledAt = new Date('2099-12-03T07:00:00Z');
});

describe('queueInterviewerEmail', () => {
  // AIV-P2-213: an interview already held is handed over for its scorecard: no "you have an interview", no calendar file.
  // SAFETY: mutation check: queued it with no `hold` -> this test failed (an email about a past interview was sent)
  it('one that is still to come is sent; one already held is only kept for its overdue reminder', async () => {
    await queueInterviewerEmail(ctx, INTERVIEW);
    expect(fake.queueMemberEmail.mock.calls[0]?.[2].hold).toBe(false);
    fake.scheduledAt = new Date('2026-12-03T07:00:00Z');
    await queueInterviewerEmail(ctx, INTERVIEW);
    expect(fake.queueMemberEmail.mock.calls[1]?.[2]).toMatchObject({ hold: true, to: 'hassan.barakat@example.com' });
  });

  it('Scenario: Confirming a time emails the interviewer: the job, round, time and scorecard link, never the candidate', async () => {
    await queueInterviewerEmail(ctx, INTERVIEW);
    expect(fake.queueMemberEmail).toHaveBeenCalledOnce();
    const [, , email] = fake.queueMemberEmail.mock.calls[0] ?? [];
    expect(email.template).toBe('interview-scheduled');
    expect(email.to).toBe('hassan.barakat@example.com');
    expect(email.sender.email).toBe('ayesha.perera@example.com');
    // SAFETY: mutation check: added candidateId to the data -> this assertion failed
    expect(email.data).toEqual({
      interviewId: INTERVIEW,
      jobTitle: 'Senior AI Engineer',
      round: 2,
      roundName: 'Round 2, evidence defence',
      scheduledAt: new Date('2099-12-03T07:00:00Z'),
      bookedAt: expect.any(Date),
      link: `https://credalent.example/app/interviews/${INTERVIEW}`,
      sequence: 0,
    });
  });

  it('a moved interview keeps its event id with the next sequence, and has a cause of its own (AIV-P1-310)', async () => {
    await queueInterviewerEmail(ctx, INTERVIEW);
    fake.timesMoved = 2;
    await queueInterviewerEmail(ctx, INTERVIEW);
    const [first, moved] = fake.queueMemberEmail.mock.calls.map(([, , email]) => email);
    expect(moved.data).toMatchObject({ interviewId: INTERVIEW, sequence: 2 });
    // Moved away and back to the same time: not the slot already emailed, so the candidate can be invited again.
    expect(moved.causedBy).not.toBe(first.causedBy);
  });

  it('queues nothing where sending is off', async () => {
    fake.outbound = false;
    await queueInterviewerEmail(ctx, INTERVIEW);
    expect(fake.queueMemberEmail).not.toHaveBeenCalled();
  });
});
