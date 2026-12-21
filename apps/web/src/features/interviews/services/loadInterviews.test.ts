import type { InterviewView } from '@credalent/interviews';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countOngoingInterviews, loadInterviews } from './loadInterviews.ts';

// AIV-P2-002: the Interviews list's read, with the workspace context and every module faked. Synthetic cast and ids only.
const ME = 'u-me';
const CPO = 'u-cpo';
const ctx = { userId: ME, workspaceId: 'w1', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  list: vi.fn(),
  job: vi.fn(),
  applicants: vi.fn(),
  rubric: vi.fn(),
  user: vi.fn(),
  workspace: vi.fn(),
  offers: vi.fn(async (): Promise<unknown[]> => []),
  members: vi.fn(async (): Promise<unknown[]> => []),
  packs: vi.fn(async (): Promise<unknown[]> => []),
  shares: vi.fn(async (): Promise<unknown[]> => []),
  jobs: vi.fn(async (): Promise<unknown[]> => []),
  rankings: vi.fn(async (): Promise<object> => ({})),
  consents: vi.fn(async (): Promise<object> => ({})),
  jobInterviewers: vi.fn(async (): Promise<{ members: unknown[]; guests: unknown[] }> => ({ members: [], guests: [] })),
}));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRankings: fake.rankings }) }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: (fn: (c: typeof ctx) => Promise<unknown>) => fake.workspace(fn),
  getWorkspaces: () => ({
    listMembers: fake.members,
    listJobInterviewers: fake.jobInterviewers,
    listClients: async () => [{ id: 'cl-falcon', name: 'Falcon Pay' }],
    getSettings: async () => ({ workWeek: 'mon_fri' }),
  }),
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    listInterviews: fake.list,
    guideStatuses: async () => new Map(),
    listConsents: fake.consents,
    listTimeOffers: fake.offers,
    listPendingInterviewers: async () => ({}),
    // AIV-P2-096: every job plans two rounds, the second named.
    getRoundPlan: async () => ({ rounds: [{ name: null }, { name: 'Technical' }], source: 'job' }),
  }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJobs: async (_c: unknown, ids: string[]) =>
      new Map(await Promise.all(ids.map(async (id) => [id, await fake.applicants()] as const))),
  }),
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    getJob: fake.job,
    listJobs: fake.jobs,
    listApprovedRubrics: async (_c: unknown, ids: string[]) => {
      const rubric = await fake.rubric();
      return new Map(rubric ? ids.map((id) => [id, rubric]) : []);
    },
  }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: fake.user,
    getUsers: async (ids: string[]) =>
      new Map(await Promise.all(ids.map(async (id) => [id, await fake.user(id)] as const))),
  }),
}));
vi.mock('@/server/notifications', () => ({
  outboundOn: () => true,
  getCopyableTexts: () => null,
  statusesByCause: async (_ctx: object, _template: string, ids: string[]) =>
    new Map(ids.flatMap((id) => (id === 'i-asked' ? [[id, 'queued']] : id === 'i-sent' ? [[id, 'sent']] : []))),
}));
// The shortlist links' answers (AIV-P1-282): none unless a test says so.
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listPacks: fake.packs, listShares: fake.shares }) }));

const interview = (over: Partial<InterviewView>): InterviewView => ({
  scorecardEarly: false,
  id: 'i1',
  workspaceId: 'w1',
  applicationId: 'a-daniel',
  jobId: 'j-ai',
  candidateId: 'p-daniel',
  round: 1,
  roundName: null,
  roundFormat: null,
  interviewerUserId: ME,
  scheduledAt: null,
  status: 'to_schedule',
  rubricVersionId: 'v2',
  competencyIds: ['c1', 'c2'],
  meetingUrl: null,
  timesMoved: 0,
  meetingTool: null,
  createdBy: ME,
  createdAt: new Date('2026-11-14T08:00:00Z'),
  ...over,
});

const done = (id: string, candidateId: string, jobId: string) =>
  interview({ id, candidateId, jobId, status: 'completed' });

const inWorkspace = () => {
  // resetAllMocks clears what they answer by default.
  fake.jobs.mockResolvedValue([{ id: 'j-ai', title: 'Senior AI Engineer' }]);
  fake.members.mockResolvedValue([{ userId: CPO, status: 'active', title: 'CPO, Payments' }]);
  fake.offers.mockResolvedValue([]);
  fake.rankings.mockResolvedValue({});
  fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
};

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('loadInterviews', () => {
  // AIV-P1-165 §12: a job's Interviews tab.
  it("with a job id, gives that job's interviews only, and counts only them", async () => {
    inWorkspace();
    const here = interview({ id: 'i1', jobId: 'j-ai' });
    const elsewhere = interview({ id: 'i2', jobId: 'j-pm', applicationId: 'a-karim', candidateId: 'p-karim' });
    fake.list.mockImplementation(async (_ctx, filter) =>
      filter === 'ongoing' ? [here, elsewhere] : [done('i3', 'p-sara', 'j-ai'), done('i4', 'p-omar', 'j-pm')],
    );
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);

    const data = await loadInterviews('j-ai');

    expect(data?.ongoing.map((row) => row.id)).toEqual(['i1']);
    expect(data?.completed.map((row) => row.id)).toEqual(['i3']);
    expect([data?.people, data?.jobs]).toEqual([1, 1]);
    // The other job is not read at all.
    // Only that job is read (its names, and AIV-P1-282's hiring owner for an interview with no time yet).
    expect(new Set(fake.job.mock.calls.map(([, jobId]) => jobId))).toEqual(new Set(['j-ai']));
    // An upper-case id in the URL opens the same tab.
    // SAFETY: mutation check: compared the id as asked -> this test failed (an empty tab)
    expect((await loadInterviews('J-AI'))?.ongoing.map((row) => row.id)).toEqual(['i1']);
  });

  it('`?job=` narrows the page to a job the member may see, and drops one they may not (AIV-P1-E23)', async () => {
    inWorkspace();
    // The contracts answer for the member's grants: only j-ai is theirs.
    const mine = interview({ id: 'i1', jobId: 'j-ai' });
    const other = interview({ id: 'i2', jobId: 'j-pm', applicationId: 'a-karim', candidateId: 'p-karim' });
    fake.jobs.mockResolvedValue([
      { id: 'j-ai', title: 'Senior AI Engineer' },
      { id: 'j-pm', title: 'Product Manager' },
    ]);
    fake.list.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [mine, other] : []));
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);

    expect((await loadInterviews(undefined, new Date(), 'J-PM'))?.ongoing.map((row) => row.id)).toEqual(['i2']);
    // An id the member has no grant for is dropped: the page shows what they may see, nothing of that job filtered on.
    // SAFETY: mutation check: filtered on the id without asking the jobs contract -> this test failed (an empty page)
    expect((await loadInterviews(undefined, new Date(), 'j-secret'))?.ongoing.map((row) => row.id)).toEqual([
      'i1',
      'i2',
    ]);
  });

  it('names each interview from the modules that own the names, on the viewer’s day', async () => {
    // 09:00 on 18 Nov in the Gulf: the Interviews artboard's "today".
    vi.useFakeTimers({ now: new Date('2026-11-18T05:00:00Z') });
    inWorkspace();
    const daniel = interview({ status: 'in_progress', scheduledAt: new Date('2026-11-18T10:00:00Z') });
    const anjali = interview({
      id: 'i2',
      applicationId: 'a-anjali',
      candidateId: 'p-anjali',
      interviewerUserId: CPO,
      status: 'scorecard_due',
      scheduledAt: new Date('2026-11-16T07:00:00Z'),
      // Planned on a version since replaced: its competency names are not the approved rubric's to give.
      rubricVersionId: 'v1',
    });
    // As the contract lists them, soonest first: the overdue 16 Nov interview leads; the page lists it after today's.
    fake.list.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [anjali, daniel] : []));
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([
      { applicationId: 'a-daniel', displayName: 'Daniel Novak' },
      { applicationId: 'a-anjali', displayName: null },
    ]);
    fake.rubric.mockResolvedValue({
      id: 'v2',
      competencies: [
        { id: 'c1', name: 'Retrieval and evaluation' },
        { id: 'c2', name: 'Cost and reliability' },
      ],
    });
    // AIV-P1-486: the workspaces contract answers who may interview on the job, and its guests not accepted yet.
    fake.jobInterviewers.mockResolvedValue({
      members: [{ userId: CPO, status: 'active' }],
      guests: [{ id: 'inv-guest', name: 'Daniel Reyes', email: 'daniel.reyes@example.com' }],
    });
    fake.user.mockResolvedValue({ displayName: 'Head of Product', email: 'cpo@example.com' });

    const data = await loadInterviews();

    expect(data?.ongoing).toEqual([
      {
        id: 'i1',
        candidate: 'Daniel Novak',
        job: 'Senior AI Engineer',
        round: 1,
        roundName: null,
        interviewer: null,
        interviewerUserId: ME,
        scheduledAt: '2026-11-18T10:00:00.000Z',
        today: true,
        status: 'in_progress',
        dueDays: null,
        competencies: ['Retrieval and evaluation', 'Cost and reliability'],
        applicationId: 'a-daniel',
        jobId: 'j-ai',
        nextRound: null,
        panel: null,
        ownerJoin: null,
        candidateId: 'p-daniel',
        moved: false,
        withdrawn: false,
        plannedAt: '2026-11-14T08:00:00.000Z',
        match: null,
        client: null,
        guide: null,
        linkOpen: false,
        guestsWaiting: [],
        meetingUrl: null,
        meetingTool: null,
      },
      {
        id: 'i2',
        candidate: null,
        job: 'Senior AI Engineer',
        round: 1,
        roundName: null,
        interviewer: 'CPO, Payments',
        interviewerUserId: CPO,
        scheduledAt: '2026-11-16T07:00:00.000Z',
        today: false,
        status: 'scorecard_due',
        dueDays: 2,
        competencies: [],
        applicationId: 'a-anjali',
        jobId: 'j-ai',
        nextRound: null,
        panel: null,
        ownerJoin: null,
        candidateId: 'p-anjali',
        moved: false,
        withdrawn: false,
        plannedAt: '2026-11-14T08:00:00.000Z',
        match: null,
        client: null,
        guide: null,
        linkOpen: false,
        guestsWaiting: [],
        meetingUrl: null,
        meetingTool: null,
      },
    ]);
    expect(data).toMatchObject({ completed: [], people: 0, jobs: 0 });
    // The job is read alone only for who may interview on it; the signed-in member is never looked up to be called "You",
    // nor one with a title.
    expect(fake.job).toHaveBeenCalledOnce();
    // AIV-P1-486: a recruiter is offered the job's members who may interview, and its guests not accepted yet, by name.
    expect(data?.interviewers).toEqual([
      { value: 'inv-guest', label: 'Daniel Reyes', jobIds: ['j-ai'], pending: true },
      { value: CPO, label: 'Head of Product', jobIds: ['j-ai'] },
    ]);
    expect(fake.user).toHaveBeenCalledExactlyOnceWith(CPO, ctx);
  });

  // SAFETY: mutation check: set `consent` for every booked row, visible or not -> this test failed (a hiring owner saw "Notes only")
  it('a booked interview the member may not see answers for (absent from the contract) gets no consent, visible with none gets null', async () => {
    inWorkspace();
    const booked = interview({ status: 'scheduled', scheduledAt: new Date('2026-11-18T10:00:00Z') });
    const other = interview({ id: 'i3', status: 'scheduled', scheduledAt: new Date('2026-11-19T10:00:00Z') });
    fake.list.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [booked, other] : []));
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);
    fake.consents.mockResolvedValue({ i3: null });
    const data = await loadInterviews();
    const consents = new Map(data?.ongoing.map((r) => [r.id, r.consent]));
    expect(consents.get('i1')).toBeUndefined();
    expect(consents.get('i3')).toBeNull();
  });

  it("gives each booked ongoing interview the candidate's consent through the contract (AIV-P1-200)", async () => {
    inWorkspace();
    const booked = interview({ status: 'scheduled', scheduledAt: new Date('2026-11-18T10:00:00Z') });
    const waiting = interview({ id: 'i2', status: 'to_schedule' });
    fake.list.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [booked, waiting] : []));
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);
    fake.consents.mockResolvedValue({
      i1: {
        transcription: true,
        challenges: false,
        extraTime: true,
        wordingVersion: 'interview-consent@1',
        answeredAt: new Date('2026-11-17T08:00:00Z'),
        withdrawnAt: null,
      },
    });
    const data = await loadInterviews();
    // Only the booked interview is asked about: an unscheduled one has no call to answer for.
    expect(fake.consents).toHaveBeenCalledExactlyOnceWith(ctx, ['i1']);
    expect(data?.ongoing.map((r) => [r.id, r.consent])).toEqual(
      expect.arrayContaining([
        [
          'i1',
          {
            transcription: true,
            challenges: false,
            extraTime: true,
            wordingVersion: 'interview-consent@1',
            withdrawnAt: null,
          },
        ],
        ['i2', undefined],
      ]),
    );
  });

  it('the summary counts the people and jobs of the completed interviews', async () => {
    inWorkspace();
    fake.list.mockImplementation(async (_ctx, filter) =>
      filter === 'completed' ? [done('i1', 'p1', 'j1'), done('i2', 'p1', 'j1'), done('i3', 'p2', 'j2')] : [],
    );
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);
    expect(await loadInterviews()).toMatchObject({ ongoing: [], people: 2, jobs: 2 });
  });

  it('offers no interviewers to a member who cannot schedule (AIV-P2-007)', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({
      value: await fn({ ...ctx, role: 'interviewer' }),
    }));
    fake.list.mockResolvedValue([]);
    expect(await loadInterviews()).toMatchObject({ interviewers: null });
    expect(fake.members).not.toHaveBeenCalled();
  });

  // AIV-P1-311: the calendar's match ring and "from Falcon Pay", from one read each.
  // SAFETY: mutation check: the interviewer's exception dropped from calendarFacts -> this test failed (a score)
  it.each([
    ['recruiter', { backed: 64, upTo: 78 }, 'Falcon Pay'],
    ['hiring_owner', { backed: 64, upTo: 78 }, null],
    ['interviewer', null, null],
  ])('a %s gets the score %o and the client %s', async (role, match, client) => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({
      value: await fn({ ...ctx, role }),
    }));
    fake.list.mockImplementation(async (_ctx, filter) =>
      filter === 'cancelled' ? [interview({ interviewerUserId: CPO, status: 'cancelled' })] : [],
    );
    fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
    fake.jobs.mockResolvedValue([{ id: 'j-ai', clientId: 'cl-falcon', hiringOwnerUserId: CPO }]);
    fake.applicants.mockResolvedValue([]);
    fake.rubric.mockResolvedValue(null);
    fake.members.mockResolvedValue([]);
    fake.rankings.mockResolvedValue({
      'j-ai': { status: 'ranked', rows: [{ candidateId: 'p-daniel', backedScore: 64, upperBound: 78 }] },
    });
    const data = await loadInterviews();
    expect(data?.cancelled).toEqual([
      expect.objectContaining({ status: 'cancelled', match, client, withdrawn: role === 'interviewer' }),
    ]);
    // One read for every list of the page, or none.
    expect(fake.rankings).toHaveBeenCalledTimes(role === 'interviewer' ? 0 : 1);
    // The jobs' titles for the one list with rows, and for who schedules their clients.
    expect(fake.jobs).toHaveBeenCalledTimes(role === 'recruiter' ? 2 : 1);
  });

  it('is null with no workspace', async () => {
    fake.workspace.mockResolvedValue(null);
    expect(await loadInterviews()).toBeNull();
  });
});

describe('countOngoingInterviews (the sidebar count)', () => {
  it('counts the ongoing list the page shows', async () => {
    inWorkspace();
    fake.list.mockResolvedValue([interview({}), interview({ id: 'i2' })]);
    expect(await countOngoingInterviews()).toEqual({ total: 2, due: 0 });
    expect(fake.list).toHaveBeenCalledExactlyOnceWith(ctx, 'ongoing');
  });

  it('says how many of them are scorecards due, for the badge’s accessible name', async () => {
    inWorkspace();
    fake.list.mockResolvedValue([interview({}), interview({ id: 'i2', status: 'scorecard_due' })]);
    expect(await countOngoingInterviews()).toEqual({ total: 2, due: 1 });
  });

  it('counts in-progress scorecards of mine as due, and not another interviewer’s', async () => {
    inWorkspace();
    fake.list.mockResolvedValue([
      interview({ status: 'in_progress' }),
      interview({ id: 'i2', status: 'scorecard_due', interviewerUserId: CPO }),
    ]);
    expect(await countOngoingInterviews()).toEqual({ total: 2, due: 1 });
  });

  it('AIV-P1-527: a panel guest’s own overdue scorecard counts once for the guest, and not once it is submitted', async () => {
    inWorkspace();
    const primary = interview({ id: 'p', status: 'scorecard_due', interviewerUserId: CPO });
    fake.list.mockResolvedValue([primary, interview({ id: 'g', status: 'scorecard_due' })]);
    expect(await countOngoingInterviews()).toEqual({ total: 2, due: 1 });
    fake.list.mockResolvedValue([primary, interview({ id: 'g', status: 'completed' })]);
    expect(await countOngoingInterviews()).toEqual({ total: 2, due: 0 });
  });

  it('a failed read gives no count, never a made-up one, and logs no detail of the error', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    inWorkspace();
    fake.list.mockRejectedValue(new Error('Daniel Novak could not be read'));
    expect(await countOngoingInterviews()).toBeNull();
    expect(write.mock.calls.map(([chunk]) => String(chunk)).join('')).not.toContain('Daniel');
  });
});

// AIV-P1-282 Scenario: Scheduling pre-adds the owner. The newest answered link decides; the job's hiring owner is
// pre-added only when that link went to her.
const TUE = { start: '2026-12-09T06:00:00.000Z', end: '2026-12-09T08:00:00.000Z' };
const answered = (at: string, clientEmail: string, willJoin: boolean) => ({
  clientName: 'Huda Client',
  clientEmail,
  respondedAt: new Date(at),
  responses: [
    { candidateId: 'p-daniel', choice: willJoin ? 'interview' : 'hold', willJoin, times: willJoin ? [TUE] : [] },
  ],
});
const load = async (links: unknown[]) => {
  inWorkspace();
  fake.list.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [interview({})] : []));
  fake.job.mockResolvedValue({ title: 'Senior QA Automation Engineer', hiringOwnerUserId: 'u-huda' });
  fake.applicants.mockResolvedValue([]);
  fake.rubric.mockResolvedValue(null);
  fake.user.mockResolvedValue({ displayName: 'Huda Client', email: 'Huda@example.com' });
  fake.packs.mockResolvedValue([{ id: 'pack-1' }]);
  fake.shares.mockResolvedValue(links);
  return (await loadInterviews())?.ongoing[0]?.ownerJoin;
};

describe("loadInterviews: the hiring owner's I'll join", () => {
  it('pre-adds the hiring owner, with her times, when the link went to her', async () => {
    expect(await load([answered('2026-12-07T10:00:00Z', 'huda@example.com', true)])).toEqual({
      client: 'Huda Client',
      userId: 'u-huda',
      times: [TUE],
    });
  });

  it('another contact who will join gives the time only; a newer answer without joining wins', async () => {
    expect((await load([answered('2026-12-07T10:00:00Z', 'rana@example.com', true)]))?.userId).toBeNull();
    expect(
      await load([
        answered('2026-12-07T10:00:00Z', 'huda@example.com', true),
        answered('2026-12-08T10:00:00Z', 'huda@example.com', false),
      ]),
    ).toBeNull();
  });
});

it('gives the offers of times still open or with none left, and my due scorecards already asked about (AIV-P1-312)', async () => {
  inWorkspace();
  fake.list.mockImplementation(async (_ctx, filter) =>
    filter === 'ongoing'
      ? ['i-asked', 'i-sent', 'i-not-asked'].map((id) =>
          interview({ id, status: 'scorecard_due', scheduledAt: new Date(0) }),
        )
      : [],
  );
  fake.job.mockResolvedValue({ title: 'Senior AI Engineer' });
  fake.applicants.mockResolvedValue([]);
  fake.rubric.mockResolvedValue(null);
  fake.user.mockResolvedValue({ email: 'me@example.com' });
  const expiresAt = new Date('2026-12-09T06:00:00.000Z');
  fake.offers.mockResolvedValueOnce([
    { interviewId: 'a', state: 'waiting', expiresAt },
    { interviewId: 'b', state: 'allGone', expiresAt },
    { interviewId: 'c', state: 'expired', expiresAt },
    { interviewId: 'd', state: 'picked', expiresAt },
    { interviewId: 'e', state: 'undelivered', expiresAt },
  ]);
  const data = await loadInterviews();
  expect(data?.timeOffers).toEqual({
    a: { state: 'waiting', until: expiresAt.toISOString() },
    b: { state: 'closed' },
    c: { state: 'closed' },
    e: { state: 'undelivered' },
  });
  expect(data?.reminded).toEqual({ 'i-asked': 'set', 'i-sent': 'used' });
});
