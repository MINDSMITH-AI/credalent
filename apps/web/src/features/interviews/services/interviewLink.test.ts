import { InterviewError } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInterviewLink } from './interviewLink.ts';

// AIV-P1-307: "Create link" from the preview where Credalent's email is off. The modules are replaced, but the text is the
// real invitation template's. The link's table, its revoking and the audit log are proven against PostgreSQL in
// tests/integration/src/interview-join.test.ts and tests/e2e/src/interview-link.unconfigured.spec.ts. Synthetic cast.
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const W1 = '0190d4a2-0000-7000-9000-000000000001';
const SARA = '0190d4a2-0000-7000-9000-0000000000aa';
const HASSAN = '0190d4a2-0000-7000-8000-0000000011bb';
const AT = '2099-12-03T07:00:00.000Z';
const TOKEN = 'synthetic-link-token-for-tests-only-0000000';
const ORIGIN = 'https://credalent.example';
const writes: string[] = [];
const fake = vi.hoisted(() => ({
  origin: 'https://credalent.example',
  interview: vi.fn(),
  issueLink: vi.fn(),
  authorize: vi.fn(),
  record: vi.fn(),
  revalidate: vi.fn(),
  log: vi.fn(),
  copyable: true,
  spans: [] as { name: string; attributes: Record<string, unknown>; exceptions: string[] }[],
}));
vi.mock('@/server/workspace', async () => {
  const { annotateSpan, withSpan } = await import('@credalent/observability');
  return {
    // As the real one: a span named for the action, the workspace id on it, the handler inside.
    workspaceAction:
      (
        action: string,
        handler: (ctx: object, input: unknown) => unknown,
        { input }: { input: { parse(v: unknown): unknown } },
      ) =>
      (raw: unknown) =>
        withSpan(`action ${action}`, async () => {
          annotateSpan({ 'workspace.id': W1 });
          return handler({ tx: {}, workspaceId: W1, userId: 'u-ayesha', role: 'recruiter' }, input.parse(raw));
        }),
    getWorkspaces: () => ({ authorize: fake.authorize, listMembers: async () => [] }),
    workspaceTimeZone: async () => 'Asia/Dubai',
  };
});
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
// No email address on record at all: the link needs none.
vi.mock('@/server/people', () => ({ getCandidates: () => ({ contactEmails: async () => [] }) }));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async () => ({ displayName: 'Hassan Barakat', email: 'hassan.barakat@example.com' }),
    getUsers: async (ids: string[]) =>
      new Map(ids.map((id) => [id, { displayName: 'Hassan Barakat', email: 'hassan.barakat@example.com' }])),
  }),
}));
vi.mock('@/server/notifications', async () => {
  const { createNotifications } = await import('@credalent/notifications/composition');
  const real = createNotifications({
    encryptionKey: Buffer.from('unit-test-only-not-a-secret-0000').toString('base64'),
    origin: fake.origin,
    synthetic: false,
  });
  return {
    // Only the text renderer and the delete-link signer, as the real one hands out where sending is off.
    getCopyableTexts: () =>
      fake.copyable ? { renderText: real.renderText, deleteUrl: real.deleteUrl, origin: fake.origin } : null,
    getNotifications: () => null,
    senderFor: async () => ({
      name: 'Ayesha Perera',
      shortName: 'Ayesha',
      email: 'ayesha.perera@example.com',
      workspace: 'Meridian Talent',
    }),
  };
});
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record: fake.record }) }));
vi.mock('@credalent/observability', async (original) => ({
  ...(await original<object>()),
  log: { info: fake.log, error: fake.log },
  // Records what a span would carry: its name, attributes and any exception passing through (as OTel does).
  withSpan: async (name: string, work: () => Promise<unknown>) => {
    const span = { name, attributes: {}, exceptions: [] as string[] };
    fake.spans.push(span);
    try {
      return await work();
    } catch (error) {
      span.exceptions.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      throw error;
    }
  },
  annotateSpan: (attributes: Record<string, unknown>) =>
    void Object.assign(fake.spans.at(-1)?.attributes ?? {}, attributes),
}));
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidate }));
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
  workspaceId: W1,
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
  fake.spans.length = 0;
  fake.copyable = true;
  fake.interview.mockResolvedValue(scheduled());
  fake.issueLink.mockImplementation(async () => {
    writes.push('link');
    return { token: TOKEN, expiresAt: new Date(AT), replaced: false };
  });
  fake.record.mockImplementation(async () => void writes.push('audit'));
});

describe('createInterviewLink', () => {
  it('Scenario: gives the link and the invitation text once, with the audit entry last and no email address needed', async () => {
    const result = await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    expect(result).toMatchObject({ ok: true, url: `${ORIGIN}/i/${TOKEN}` });
    if (!result.ok) throw new Error('refused');
    // The email's own plain text: the greeting, the page link and the signed delete-data link.
    expect(result.text).toContain('Dear Sara,');
    expect(result.text).toContain(`Open your interview page:\n${ORIGIN}/i/${TOKEN}`);
    expect(result.text).toMatch(new RegExp(`Ask us to delete your data: ${ORIGIN}/l/delete/\\S+`));
    expect(result.text).not.toMatch(/teams\.microsoft|meet\.google|zoom\.us/);
    expect(fake.authorize).toHaveBeenCalledWith(expect.anything(), 'interview.schedule', {
      jobId: 'j-ai',
      clientId: null,
    });
    expect(fake.issueLink).toHaveBeenCalledExactlyOnceWith(expect.anything(), INTERVIEW);
    expect(fake.record).toHaveBeenCalledExactlyOnceWith(
      { tx: {}, workspaceId: W1, actor: { type: 'user', id: 'u-ayesha' } },
      {
        action: 'interview.invitation_link_created',
        subject: { type: 'interview', id: INTERVIEW },
        after: { replaced: false },
      },
    );
    expect(writes).toEqual(['link', 'audit']);
    // The Interviews page then shows the row's new state.
    expect(fake.revalidate).toHaveBeenCalledExactlyOnceWith('/app', 'layout');
  });

  it('audits whether it replaced an open link, and never the token, the link or the text', async () => {
    fake.issueLink.mockImplementationOnce(async () => ({ token: TOKEN, expiresAt: new Date(AT), replaced: true }));
    await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    const entry = JSON.stringify(fake.record.mock.calls);
    expect(entry).toContain('"replaced":true');
    expect(entry).not.toContain(TOKEN);
    expect(entry).not.toMatch(/Sara|Open your interview page|\/i\//);
  });

  // SAFETY: mutation check: removed the `!copy` refusal (created a link where email is on) -> this test failed
  it('is refused where email is on, and creates nothing', async () => {
    fake.copyable = false;
    expect(await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(fake.issueLink).not.toHaveBeenCalled();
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
      'the interview moved to another time',
      () => fake.interview.mockResolvedValue(scheduled({ scheduledAt: new Date('2099-12-05T07:00:00Z') })),
      AT,
      'changed',
    ],
    [
      'the interview was started in another window',
      () => fake.interview.mockResolvedValue(scheduled({ status: 'in_progress' })),
      AT,
      'changed',
    ],
  ])('creates no link when %s', async (_situation, arrange, scheduledAt, error) => {
    arrange();
    expect(await createInterviewLink({ interviewId: INTERVIEW, scheduledAt })).toEqual({ ok: false, error });
    expect(fake.issueLink).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the `interview.schedule` check from bookedInterview -> this test failed (a link was created)
  it('gives an interviewer or hiring owner the 403 page, and another workspace’s interview the 404 page, creating nothing', async () => {
    fake.authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT })).rejects.toThrow('403');
    fake.interview.mockResolvedValueOnce(null);
    await expect(createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT })).rejects.toThrow('404');
    expect(fake.issueLink).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `not_schedulable` mapping -> this test failed (it said "failed" and logged an error)
  it('says "changed", and logs nothing, when the interview moved while the link was made (the row lock refused it)', async () => {
    fake.issueLink.mockRejectedValueOnce(new InterviewError('not_schedulable'));
    expect(await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({
      ok: false,
      error: 'changed',
    });
    expect(fake.log).not.toHaveBeenCalled();
    expect(fake.record).not.toHaveBeenCalled();
  });

  it('a failed save says so, and the log holds the error name only: no token, link or text', async () => {
    fake.record.mockRejectedValueOnce(new Error(`could not write ${TOKEN} for Sara at ${ORIGIN}/i/${TOKEN}`));
    expect(await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT })).toEqual({
      ok: false,
      error: 'failed',
    });
    const logged = JSON.stringify(fake.log.mock.calls);
    expect(fake.log).toHaveBeenCalledOnce();
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toMatch(/Sara|credalent\.example/);
  });

  it('logs nothing when it works, and an input that is not an interview and a time is not found', async () => {
    await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    expect(fake.log).not.toHaveBeenCalled();
    expect(await createInterviewLink({ interviewId: 'x' })).toEqual({ ok: false, error: 'changed' });
  });

  // SAFETY: mutation check: put the link on the span (annotateSpan({ 'link.url': url }) in createInvitationLink) -> this test failed
  it('the span, its attributes and any exception through it carry no token, link, text or candidate name', async () => {
    await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    fake.copyable = false;
    await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    fake.copyable = true;
    fake.interview.mockResolvedValueOnce(scheduled({ status: 'in_progress' }));
    await createInterviewLink({ interviewId: INTERVIEW, scheduledAt: AT });
    expect(fake.spans.map((s) => s.name)).toEqual(Array(3).fill('action interview.schedule'));
    // The refusals are thrown through the span, so their messages are recorded: names only, no value.
    expect(fake.spans.some((s) => s.exceptions.length > 0)).toBe(true);
    const telemetry = JSON.stringify(fake.spans);
    expect(telemetry).toContain(W1);
    expect(telemetry).not.toContain(TOKEN);
    expect(telemetry).not.toMatch(/\/i\/|credalent\.example|Open your interview page|Sara|Hassan|example\.com/);
  });
});
