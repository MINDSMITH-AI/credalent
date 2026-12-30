import { DbQueryError } from '@credalent/db/client';
import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invitationRecipient, sendInterviewInvitation } from './interviewInvitation.ts';

// AIV-P2-090: "Send invitation" from the preview. The modules are replaced; the one-invitation-per-slot index and the
// audit log are proven against PostgreSQL in tests/integration/src/notifications.test.ts. Synthetic cast (personas.md).
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const SARA = '0190d4a2-0000-7000-9000-0000000000aa';
const HASSAN = '0190d4a2-0000-7000-8000-0000000011bb';
const AT = '2099-12-03T07:00:00.000Z';
const writes: string[] = [];
const fake = vi.hoisted(() => ({
  interview: vi.fn(),
  issueLink: vi.fn(),
  person: vi.fn(),
  authorize: vi.fn(),
  queueEmail: vi.fn(),
  record: vi.fn(),
  outbound: true,
}));
vi.mock('@/server/workspace', () => ({
  workspaceAction:
    (
      _action: string,
      handler: (ctx: object, input: unknown) => unknown,
      { input }: { input: { parse(v: unknown): unknown } },
    ) =>
    (raw: unknown) =>
      handler({ tx: {}, workspaceId: 'w1', userId: 'u-ayesha', role: 'recruiter' }, input.parse(raw)),
  getWorkspaces: () => ({ authorize: fake.authorize, listMembers: async () => [] }),
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
const TOKEN = 'synthetic-link-token-for-tests-only-0000000';
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({ getInterview: fake.interview, issueCandidateLink: fake.issueLink }),
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    getJob: async () => ({ id: 'j-ai', clientId: null, title: 'Senior AI Engineer' }),
    listJobs: async () => [{ id: 'j-ai', title: 'Senior AI Engineer' }],
    listApprovedRubrics: async () =>
      new Map([['j-ai', { id: 'r1', competencies: [{ id: 'c1', name: 'Retrieval and evaluation' }] }]]),
  }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJobs: async () => new Map([['j-ai', [{ applicationId: 'a1', displayName: 'Sara Al Qahtani' }]]]),
  }),
}));
// AIV-P1-296: the recipient is the first of `contactEmails` (her own, then a merged record's); `fake.person`'s emails
// stand for that list, and her own record is never read for an address.
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ contactEmails: async () => ((await fake.person()) as { emails: string[] }).emails }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async () => ({ displayName: 'Hassan Barakat', email: 'hassan.barakat@example.com' }),
    getUsers: async (ids: string[]) =>
      new Map(ids.map((id) => [id, { displayName: 'Hassan Barakat', email: 'hassan.barakat@example.com' }])),
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound
      ? {
          notifications: { queueEmail: fake.queueEmail, deleteUrl: () => 'https://credalent.example/l/delete/tok' },
          origin: 'https://credalent.example',
        }
      : null,
  senderFor: async () => ({
    name: 'Ayesha Perera',
    shortName: 'Ayesha',
    email: 'ayesha.perera@example.com',
    workspace: 'Meridian Talent',
  }),
}));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record: fake.record }) }));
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

const scheduled = (over: Record<string, unknown> = {}) => ({
  id: INTERVIEW,
  workspaceId: 'w1',
  applicationId: 'a1',
  jobId: 'j-ai',
  candidateId: SARA,
  round: 2,
  roundName: 'Round 2, evidence defence',
  roundFormat: null,
  interviewerUserId: HASSAN,
  scheduledAt: new Date(AT),
  status: 'scheduled',
  rubricVersionId: 'r1',
  competencyIds: ['c1'],
  meetingUrl: null,
  meetingTool: null,
  createdBy: 'u-ayesha',
  createdAt: new Date('2026-11-20T08:00:00Z'),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  fake.outbound = true;
  fake.interview.mockResolvedValue(scheduled());
  fake.issueLink.mockImplementation(async () => ({ token: TOKEN, expiresAt: new Date(AT) }));
  fake.person.mockResolvedValue({ id: SARA, displayName: 'Sara Al Qahtani', emails: ['sara.al.qahtani@example.com'] });
  fake.queueEmail.mockImplementation(async () => void writes.push('email'));
  fake.record.mockImplementation(async () => void writes.push('audit'));
});

describe('invitationRecipient (AIV-P1-774)', () => {
  const of = { interviewId: INTERVIEW, scheduledAt: AT };

  it('gives an admin or recruiter the address the send uses, writing and logging nothing', async () => {
    const logged = [vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'error')];
    expect(await invitationRecipient(of)).toEqual({ email: 'sara.al.qahtani@example.com', meetingTool: null });
    expect(fake.authorize).toHaveBeenCalledWith(expect.anything(), 'interview.schedule', {
      jobId: 'j-ai',
      clientId: null,
    });
    for (const call of logged) expect(call).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  // SAFETY: mutation check: removed the authorize call from bookedInterview -> this test failed (resolved the address)
  it('refuses anyone who may not schedule on the job, before the address is read', async () => {
    fake.authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(invitationRecipient(of)).rejects.toThrow('403');
    expect(fake.person).not.toHaveBeenCalled();
  });

  it('gives the call tool as the interview stores it now', async () => {
    fake.interview.mockResolvedValueOnce(scheduled({ meetingTool: 'teams' }));
    expect(await invitationRecipient(of)).toMatchObject({ meetingTool: 'teams' });
  });

  it('has no email with none on record, says a moved or past slot, and is null for a malformed input', async () => {
    fake.person.mockResolvedValueOnce({ id: SARA, displayName: 'Sara Al Qahtani', emails: [] });
    expect(await invitationRecipient(of)).toEqual({ email: null, meetingTool: null });
    expect(await invitationRecipient({ ...of, scheduledAt: '2099-12-09T07:00:00.000Z' })).toBe('changed');
    const past = '2020-01-01T07:00:00.000Z';
    fake.interview.mockResolvedValueOnce(scheduled({ scheduledAt: new Date(past) }));
    expect(await invitationRecipient({ ...of, scheduledAt: past })).toBe('pastTime');
    expect(await invitationRecipient({ interviewId: 'x' })).toBeNull();
  });
});

describe('sendInterviewInvitation', () => {
  it('Scenario: Send invitation queues one email to the candidate, from the recruiter, then the audit entry last', async () => {
    expect(await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({ ok: true });
    expect(fake.authorize).toHaveBeenCalledWith(expect.anything(), 'interview.schedule', {
      jobId: 'j-ai',
      clientId: null,
    });
    expect(fake.queueEmail).toHaveBeenCalledOnce();
    const [, email] = fake.queueEmail.mock.calls[0] ?? [];
    expect(email).toMatchObject({
      template: 'interview-invitation',
      to: 'sara.al.qahtani@example.com',
      sender: { name: 'Ayesha Perera', email: 'ayesha.perera@example.com', workspace: 'Meridian Talent' },
      data: {
        jobTitle: 'Senior AI Engineer',
        firstName: 'Sara',
        round: 2,
        roundName: 'Round 2, evidence defence',
        interviewer: 'Hassan Barakat',
        scheduledAt: new Date(AT),
        competencies: ['Retrieval and evaluation'],
        interviewUrl: `https://credalent.example/i/${TOKEN}`,
        meetingTool: null,
        deleteUrl: 'https://credalent.example/l/delete/tok',
      },
    });
    expect(email.causedBy).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(fake.record).toHaveBeenCalledWith(
      { tx: {}, workspaceId: 'w1', actor: { type: 'user', id: 'u-ayesha' } },
      { action: 'interview.invitation_sent', subject: { type: 'interview', id: INTERVIEW } },
    );
    expect(writes).toEqual(['email', 'audit']);
  });

  it('Scenario: the invitation carries the interview page link and the call tool, never the meeting link (AIV-P1-199)', async () => {
    const meetingUrl = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
    fake.interview.mockResolvedValueOnce(scheduled({ meetingUrl, meetingTool: 'teams' }));
    await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT });
    const [, email] = fake.queueEmail.mock.calls[0] ?? [];
    expect(email.data).toMatchObject({ interviewUrl: `https://credalent.example/i/${TOKEN}`, meetingTool: 'teams' });
    expect(JSON.stringify(email)).not.toContain('teams.microsoft.com');
    // The link is made in the send's own transaction, before the email, for the interview being invited.
    expect(fake.issueLink).toHaveBeenCalledWith(expect.anything(), INTERVIEW);
  });

  it('issues no link when the invitation is refused', async () => {
    fake.person.mockResolvedValue({ id: SARA, displayName: 'Sara Al Qahtani', emails: [] });
    await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT });
    expect(fake.issueLink).not.toHaveBeenCalled();
  });

  it('gives the same slot the same cause, and another slot another, so the database queues one per slot', async () => {
    await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT });
    await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT });
    const later = '2099-12-04T10:00:00.000Z';
    fake.interview.mockResolvedValueOnce(scheduled({ scheduledAt: new Date(later) }));
    await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: later });
    const causes = fake.queueEmail.mock.calls.map(([, email]) => email.causedBy);
    expect(causes[0]).toBe(causes[1]);
    expect(causes[2]).not.toBe(causes[0]);
  });

  it('answers sent, writing nothing more, when the slot was already sent (the unique index refused the second)', async () => {
    fake.queueEmail.mockRejectedValueOnce(
      new DbQueryError('insert', { code: '23505', constraint_name: 'message_interview_invitation_key' }),
    );
    expect(await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({ ok: true });
    expect(fake.record).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the interview time has passed',
      () =>
        fake.interview.mockResolvedValue(
          scheduled({ scheduledAt: new Date('2020-01-01T07:00:00Z'), status: 'scorecard_due' }),
        ),
      '2020-01-01T07:00:00.000Z',
      'pastTime',
    ],
    [
      "Sara's record has no email address",
      () => fake.person.mockResolvedValue({ id: SARA, displayName: 'Sara Al Qahtani', emails: [] }),
      AT,
      'noEmail',
    ],
    [
      'the interview moved to another time',
      () => fake.interview.mockResolvedValue(scheduled({ scheduledAt: new Date('2099-12-05T07:00:00Z') })),
      AT,
      'changed',
    ],
    ['sending is off here', () => (fake.outbound = false), AT, 'failed'],
  ])('queues nothing when %s', async (_situation, arrange, scheduledAt, error) => {
    arrange();
    expect(await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt })).toEqual({ ok: false, error });
    expect(fake.queueEmail).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `not_schedulable` mapping -> this test failed (it said "failed" and logged an error)
  it('says "changed", and logs nothing, when the interview moved while the link was made (the row lock refused it)', async () => {
    const logged = vi.spyOn(log, 'error').mockReturnValue(undefined);
    fake.issueLink.mockRejectedValueOnce(new InterviewError('not_schedulable'));
    expect(await sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({
      ok: false,
      error: 'changed',
    });
    expect(logged).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  it('gives an interviewer without the recruiter role the 403 page, and another workspace’s interview the 404 page', async () => {
    fake.authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT })).rejects.toThrow('403');
    fake.interview.mockResolvedValueOnce(null);
    await expect(sendInterviewInvitation({ interviewId: INTERVIEW, scheduledAt: AT })).rejects.toThrow('404');
    expect(fake.queueEmail).not.toHaveBeenCalled();
  });
});
