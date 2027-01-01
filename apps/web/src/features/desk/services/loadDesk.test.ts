import { ForbiddenError } from '@credalent/workspaces';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDesk } from './loadDesk.ts';

// AIV-P1-266 (before it AIV-P2-016 to AIV-P2-018): what the desk reads and shows per role, with the workspace context
// and every source module faked (each module authorises its own read; the integration suites prove those). Synthetic
// cast and ids only.
const ME = 'u-me';
const OTHER = 'u-other';
const ctx = { userId: ME, workspaceId: 'w1', role: 'recruiter', tx: {} };
const at = new Date('2026-11-14T08:00:00.000Z');
const job = (id: string, title: string, stage = 'collecting_evidence', team: string | null = null) => ({
  id,
  title,
  stage,
  team,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  clientId: 'falcon',
});
const fake = vi.hoisted(() => ({
  hiredOn: new Map<string, string>(),
  jobs: vi.fn(async (): Promise<unknown[]> => []),
  approvals: vi.fn(async (): Promise<unknown[]> => []),
  toApprove: vi.fn(async (): Promise<unknown[]> => []),
  packs: vi.fn(async (): Promise<unknown[]> => []),
  clients: vi.fn(async (): Promise<unknown[]> => [{ id: 'falcon', name: 'Falcon Pay' }]),
  rankings: vi.fn(async (): Promise<Record<string, unknown>> => ({})),
  applications: vi.fn(async (): Promise<unknown[]> => []),
  requests: vi.fn(async (): Promise<unknown[]> => []),
  undelivered: vi.fn(async (): Promise<unknown[]> => []),
  cvStatuses: vi.fn(async (): Promise<unknown[]> => []),
  asked: vi.fn(),
  interviews: vi.fn(async (): Promise<unknown[]> => []),
  other: { role: 'recruiter', status: 'active' },
  offers: vi.fn(async (): Promise<unknown[]> => []),
  rows: vi.fn(async (_ctx: unknown, _mine: unknown[], _now: Date): Promise<unknown[]> => []),
  openSynthetic: false,
  answered: [] as unknown[],
  people: new Map<string, { displayName: string }>(),
  hires: vi.fn(async (): Promise<unknown> => ({})),
  // Each user's own active memberships, as the named read keyed on the user returns them (oldest first).
  memberships: {} as Record<string, { id: string; name: string; synthetic: boolean; status: string }[]>,
  listMyWorkspaces: vi.fn(async (userId: string): Promise<unknown[]> => fake.memberships[userId] ?? []),
}));
/** A batched read (AIV-P1-574) that answers every job alike. */
const forJobs = vi.hoisted(() => async (read: () => unknown, ids: Iterable<string>) => {
  const answers = new Map<string, unknown>();
  for (const id of ids) answers.set(id, await read());
  return answers;
});
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
  currentMembership: async () => ({ workspaceId: ctx.workspaceId, synthetic: fake.openSynthetic }),
  workspaceTimeZone: async () => 'Asia/Dubai',
  getWorkspaces: () => ({
    listMembers: async () => [{ userId: OTHER, title: 'VP Engineering', ...fake.other }],
    listClients: fake.clients,
    listMyWorkspaces: fake.listMyWorkspaces,
  }),
}));
vi.mock('@/server/insights', () => ({ getInsights: () => ({ getHires: fake.hires }) }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    listJobs: fake.jobs,
    listRubricApprovals: fake.approvals,
    listRubricsToApprove: fake.toApprove,
  }),
}));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRankings: fake.rankings }) }));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    listWorkspacePacks: fake.packs,
    listMyClientLinks: async () => [],
    listHiresForJobs: async () => fake.hiredOn,
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listOpenRequestsForJobs: (_c: unknown, ids: string[]) => forJobs(fake.requests, ids),
    listAnsweredRequests: async () => fake.answered,
    listUndeliveredRequests: fake.undelivered,
    listCvStatusesForJobs: (_c: unknown, of: Map<string, string[]>) => {
      fake.asked(of);
      return forJobs(fake.cvStatuses, of.keys());
    },
    listCvStatuses: fake.cvStatuses,
  }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({ listApplicationsForJobs: (_c: unknown, ids: string[]) => forJobs(fake.applications, ids) }),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({ listInterviews: fake.interviews, listTimeOffers: fake.offers }),
}));
vi.mock('@/features/interviews', () => ({ toInterviewRows: fake.rows }));
vi.mock('@/server/files', () => ({ getFiles: () => null }));
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ getPeople: async () => fake.people, contactEmailsOf: async () => new Map() }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({ getUsers: async () => new Map() }),
  getSessionUserId: async () => ctx.userId,
}));

const scorecard = {
  id: 'i1',
  interviewerUserId: ME,
  jobId: 'qa',
  status: 'scorecard_due',
  job: 'Senior AI Engineer',
  candidate: 'Daniel Novak',
  round: 1,
};
const approval = (hiringOwnerUserId: string) => ({
  versionId: 'v1',
  jobId: 'qa',
  title: 'Staff Backend Engineer',
  version: 2,
  status: 'awaiting_approval',
  hiringOwnerUserId,
  sentAt: at,
});
const row = (candidateId: string, backedScore: number, verifiedScore: number) => ({
  candidateId,
  backedScore,
  verifiedScore,
  skills: [],
  assessedAt: at,
});

const setUp = (role: string) => {
  ctx.role = role;
  fake.jobs.mockResolvedValue([job('qa', 'QA Automation Engineer'), job('old', 'Closed job', 'closed')]);
  fake.rankings.mockResolvedValue({
    qa: { status: 'ranked', rubricVersionId: 'v1', rows: [row('priya', 82, 60), row('ali', 64, 0)] },
  });
  fake.applications.mockResolvedValue([
    { applicationId: 'a-priya', personId: 'priya', stage: 'assessing', receivedAt: at },
    { applicationId: 'a-ali', personId: 'ali', stage: 'assessing', receivedAt: at },
    { applicationId: 'a-new', personId: 'new', stage: 'new', receivedAt: at },
  ]);
  fake.packs.mockResolvedValue([
    { id: 'pk1', jobId: 'qa', status: 'ready', preparedAt: at, links: { active: 0, expired: 0, revoked: 0 } },
  ]);
  fake.requests.mockResolvedValue([{ candidateId: 'ali', status: 'sent', sentAt: at }]);
  fake.interviews.mockResolvedValue([{ interviewerUserId: ME, status: 'scorecard_due' }, { interviewerUserId: OTHER }]);
  // The faked row builder returns one scorecard per interview it is handed: only my interviews reach it.
  fake.rows.mockImplementation(async (_c: unknown, mine: unknown[]) => mine.map(() => scorecard));
};
const offerCards = async () => (await loadDesk())?.you.filter((i) => i.kind === 'timeOffer');
const kinds = (items: { kind: string }[] | undefined) => (items ?? []).map((i) => i.kind);

afterEach(() => {
  vi.clearAllMocks();
  fake.openSynthetic = false;
  fake.answered = [];
  fake.people = new Map();
  fake.memberships = {};
});

// AIV-P1-333: "Not yet assessed" counts the Inbox's people with no first pass; "Round N complete" waits for a decision.
describe('loadDesk first pass and round cards', () => {
  it('"Not yet assessed" counts the person the ranking does not list; a round with every scorecard in asks for a decision', async () => {
    setUp('recruiter');
    fake.interviews.mockImplementation(async (...args: unknown[]) =>
      args[1] === 'completed'
        ? [
            {
              jobId: 'qa',
              round: 1,
              roundName: null,
              status: 'completed',
              scheduledAt: new Date('2026-11-12T08:00:00Z'),
            },
            { jobId: 'qa', round: 1, roundName: null, status: 'completed', scheduledAt: null, createdAt: at },
          ]
        : [],
    );
    const desk = await loadDesk();
    expect(desk?.you.find((i) => i.kind === 'triage')).toMatchObject({ count: 1, pending: 1 });
    expect(desk?.you.find((i) => i.kind === 'roundDone')).toMatchObject({ jobId: 'qa', round: 1, since: at });
  });

  it('counts new applications as people the Inbox lists: an archived person is out, one person on two applications is one (AIV-P1-489)', async () => {
    setUp('recruiter');
    fake.applications.mockResolvedValue([
      { applicationId: 'a1', personId: 'p1', stage: 'new', receivedAt: at },
      { applicationId: 'a2', personId: 'p1', stage: 'first_pass_done', receivedAt: at },
      { applicationId: 'a3', personId: 'p2', stage: 'new', receivedAt: at, archivedAt: at },
      { applicationId: 'a4', personId: 'p3', stage: 'removed', receivedAt: at },
    ]);
    expect((await loadDesk())?.you.find((i) => i.kind === 'triage')).toMatchObject({ count: 1 });
  });

  it('a decided pack on the job leaves no "Round N complete" card', async () => {
    setUp('recruiter');
    fake.interviews.mockImplementation(async (...args: unknown[]) =>
      args[1] === 'completed' ? [{ jobId: 'qa', round: 1, roundName: null, status: 'completed' }] : [],
    );
    fake.packs.mockResolvedValue([
      { id: 'pk1', jobId: 'qa', status: 'decided', preparedAt: at, links: { active: 1, expired: 0, revoked: 0 } },
    ]);
    expect(kinds((await loadDesk())?.you)).not.toContain('roundDone');
  });
});

// AIV-P1-786 (F152, F153): the three things that waited while the desk said "Nothing needs you today".
describe('Scenario: Waiting work is on the desk', () => {
  it('lists the person with no interview time and the people with no decision, and counts them by stage', async () => {
    setUp('recruiter');
    fake.rankings.mockResolvedValue({ qa: { status: 'ranked', rubricVersionId: 'v1', rows: [] } });
    fake.requests.mockResolvedValue([]);
    const person = (id: string, stage: string) => ({ applicationId: `a-${id}`, personId: id, stage, receivedAt: at });
    fake.applications.mockResolvedValue([
      person('omar', 'interview'),
      person('sara', 'round2_shortlist'),
      ...['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => person(id, 'assessing')),
    ]);
    fake.packs.mockResolvedValue([
      {
        id: 'pk1',
        jobId: 'qa',
        status: 'decided',
        preparedAt: at,
        links: { active: 1, expired: 0, revoked: 0 },
        hired: 1,
      },
    ]);
    fake.hiredOn = new Map([['qa', 'sara']]);
    fake.interviews.mockImplementation(async (...args: unknown[]) =>
      args[1] === 'ongoing'
        ? [
            {
              id: 'i9',
              jobId: 'qa',
              candidateId: 'omar',
              status: 'to_schedule',
              interviewerUserId: OTHER,
              createdAt: at,
            },
          ]
        : [],
    );
    const desk = await loadDesk();
    expect(desk?.you.find((i) => i.kind === 'toSchedule')).toMatchObject({ jobId: 'qa', count: 1 });
    expect(desk?.you.find((i) => i.kind === 'undecided')).toMatchObject({ jobId: 'qa', count: 6 });
    expect(desk?.jobs?.[0]?.stages).toMatchObject({ assessing: 6, interview: 1, hired: 1, round2: 0 });
    fake.hiredOn = new Map();
  });

  // A draft is on no card, and neither is a colleague's answered request (only the asker's desk lists it).
  it.each([
    ['an unsent draft', 'draft', false, 1],
    ['an answer to a colleague’s request', 'answered', false, 1],
    ['an answer to her own request', 'answered', true, 0],
    ['a request still out', 'sent', false, 0],
  ])('a person with %s is on a card', async (_case, status, mine, undecided) => {
    setUp('recruiter');
    fake.rankings.mockResolvedValue({ qa: { status: 'ranked', rubricVersionId: 'v1', rows: [] } });
    fake.applications.mockResolvedValue([
      { applicationId: 'a-omar', personId: 'omar', stage: 'assessing', receivedAt: at },
    ]);
    fake.requests.mockResolvedValue([{ id: 'r1', candidateId: 'omar', status, sentAt: at }]);
    fake.answered = mine ? [{ requestId: 'r1', candidateId: 'omar', jobId: 'qa' }] : [];
    fake.people = new Map([['omar', { displayName: 'Omar Al Suwaidi' }]]);
    const desk = await loadDesk();
    expect(desk?.you.filter((i) => i.kind === 'undecided')).toHaveLength(undecided);
  });

  it('a job she only looks at gives her no card to act on', async () => {
    setUp('recruiter');
    Object.assign(ctx, { reach: { lookJobIds: ['qa'] } });
    fake.requests.mockResolvedValue([]);
    fake.interviews.mockImplementation(async (...args: unknown[]) =>
      args[1] === 'ongoing'
        ? [
            {
              id: 'i9',
              jobId: 'qa',
              candidateId: 'omar',
              status: 'to_schedule',
              interviewerUserId: OTHER,
              createdAt: at,
            },
          ]
        : [],
    );
    const shown = kinds((await loadDesk())?.you);
    Object.assign(ctx, { reach: undefined });
    expect(shown).not.toContain('toSchedule');
    expect(shown).not.toContain('undecided');
  });

  it('a time already offered waits on the candidate, not on the recruiter', async () => {
    setUp('recruiter');
    fake.interviews.mockImplementation(async (...args: unknown[]) =>
      args[1] === 'ongoing'
        ? [
            {
              id: 'i9',
              jobId: 'qa',
              candidateId: 'omar',
              status: 'to_schedule',
              interviewerUserId: OTHER,
              createdAt: at,
            },
          ]
        : [],
    );
    fake.offers.mockResolvedValue([{ interviewId: 'i9', state: 'waiting', offeredBy: ME, offeredAt: at }]);
    expect(kinds((await loadDesk())?.you)).not.toContain('toSchedule');
  });
});

describe('loadDesk counts', () => {
  it.each(['recruiter', 'hiring_owner'])(
    'AIV-P1-776: an empty result on an unreadable CV is not counted as assessed (%s)',
    async (role) => {
      setUp(role);
      fake.rankings.mockResolvedValue({
        qa: {
          status: 'ranked',
          rubricVersionId: 'v1',
          rows: [row('priya', 82, 60), { ...row('ali', 0, 0), notYetScored: true }],
        },
      });
      fake.cvStatuses.mockResolvedValue([
        { candidateId: 'ali', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null },
      ]);
      expect((await loadDesk())?.jobs?.[0]).toMatchObject({ jobId: 'qa', assessed: 1 });
      // The recruiter's one read holds the empty result beside the Inbox's people.
      if (role === 'recruiter') expect(fake.asked.mock.calls[0]?.[0].get('qa')).toEqual(['new', 'ali']);
    },
  );
});

describe('loadDesk: a hiring owner and a person merged away', () => {
  // AIV-P1-776: `listRankings` keeps their result, but they have no application, and evidence refuses such a person.
  // SAFETY: mutation check: passed every ranking row to assessedRankings -> this test failed (ForbiddenError)
  it('never asks for their CV status, and the desk loads', async () => {
    setUp('hiring_owner');
    fake.rankings.mockResolvedValue({
      qa: {
        status: 'ranked',
        rubricVersionId: 'v1',
        rows: [row('priya', 82, 60), { ...row('gone', 0, 0), notYetScored: true }],
      },
    });
    fake.cvStatuses.mockImplementation(async (...args: unknown[]) => {
      if ((args[2] as string[] | undefined)?.includes('gone')) throw new ForbiddenError();
      return [];
    });
    expect((await loadDesk())?.jobs?.[0]).toMatchObject({ jobId: 'qa', assessed: 1 });
    expect(fake.cvStatuses).not.toHaveBeenCalled();
  });
});

describe('loadDesk per role', () => {
  it("a recruiter gets the cards in the board's order and a card per open job, from one ranking read", async () => {
    setUp('recruiter');
    const desk = await loadDesk();
    expect(kinds(desk?.you)).toEqual(['interview', 'proof', 'pack', 'triage', 'scorecard']);
    // Since the assessment, never the moment the page is opened: the Value dashboard shows the same card (AIV-P1-771).
    expect(desk?.you[0]).toMatchObject({ kind: 'interview', applicationIds: ['a-priya'], since: at });
    expect(desk?.you[2]).toMatchObject({ kind: 'pack', client: 'Falcon Pay' });
    // X6: every open job's ranking in one assessment read; a closed job has no card.
    expect(fake.rankings).toHaveBeenCalledExactlyOnceWith(ctx, ['qa']);
    expect(desk?.jobs).toEqual([
      {
        jobId: 'qa',
        title: 'QA Automation Engineer',
        client: 'Falcon Pay',
        cvs: 3,
        assessed: 2,
        stages: {
          toAssess: 1,
          assessing: 2,
          interview: 0,
          round2: 0,
          hired: 0,
          notAdvanced: 0,
          saved: 0,
          withdrawn: 0,
        },
        best: { backed: 82 },
        counts: { interview: 1, verifyFirst: 1, maybe: 0, moreEvidence: 0 },
        coverage: { backed: 0, claim: 0, unknown: 0 },
        next: { kind: 'sendShortlist', packId: 'pk1' },
      },
    ]);
    expect(desk?.canAddJob).toBe(true);
  });

  it('my own offers of interview times that were answered or have none left are cards (AIV-P1-312)', async () => {
    setUp('recruiter');
    const offered = { offeredBy: ME, offeredAt: at, expiresAt: at };
    fake.interviews.mockResolvedValue(['i1', 'i2', 'i3', 'i4'].map((id) => ({ id, interviewerUserId: OTHER })));
    fake.rows.mockImplementation(async (_c: unknown, mine: unknown[]) =>
      (mine as { id: string }[]).map(({ id }) => ({ id, job: 'Senior AI Engineer', candidate: 'Huda Al Mansoori' })),
    );
    fake.offers.mockResolvedValue([
      { ...offered, interviewId: 'i1', state: 'picked', at },
      { ...offered, interviewId: 'i2', state: 'allGone', times: [] },
      { ...offered, interviewId: 'i3', state: 'waiting', times: [] },
      { ...offered, interviewId: 'i4', state: 'picked', at, offeredBy: OTHER },
    ]);
    expect(await offerCards()).toMatchObject([
      { interviewId: 'i1', candidate: 'Huda Al Mansoori', at: at.toISOString(), undelivered: false },
      { interviewId: 'i2', at: null },
    ]);
    // Whoever offered i4 has left, or no longer recruits: it reaches the other recruiters instead of nobody.
    // SAFETY: mutation check: showed only the member's own offers again -> this test failed (i4 reached nobody)
    for (const other of [
      { role: 'recruiter', status: 'removed' },
      { role: 'hiring_owner', status: 'active' },
    ]) {
      fake.other = other;
      expect((await offerCards())?.map((c) => 'interviewId' in c && c.interviewId)).toEqual(['i1', 'i2', 'i4']);
    }
    fake.other = { role: 'recruiter', status: 'active' };
    fake.offers.mockResolvedValue([]);
  });

  it('a hiring owner gets the rubric sent to them, but no shortlist, invite, proof, triage or client names', async () => {
    setUp('hiring_owner');
    fake.approvals.mockResolvedValue([approval(ME)]);
    const desk = await loadDesk();
    expect(kinds(desk?.you)).toEqual(['ownerRubric', 'scorecard']);
    expect(kinds(desk?.others)).not.toContain('approval');
    expect(fake.clients).not.toHaveBeenCalled();
    expect(fake.requests).not.toHaveBeenCalled();
    expect(desk?.jobs?.[0]).toMatchObject({ client: null, next: { kind: 'openCandidates' } });
    expect(desk?.canAddJob).toBe(false);
  });

  it('Scenario: an interviewer sees only their own scorecards, with no job field and no pack', async () => {
    setUp('interviewer');
    const desk = await loadDesk();
    expect(kinds(desk?.you)).toEqual(['scorecard']);
    expect(fake.rows).toHaveBeenCalledWith(ctx, [{ interviewerUserId: ME, status: 'scorecard_due' }], expect.any(Date));
    expect(fake.packs).not.toHaveBeenCalled();
    expect(desk?.jobs).toBeNull();
    expect(fake.rankings).not.toHaveBeenCalled();
  });

  it('a scorecard with no booked time waits from when its interview was planned, not from now (AIV-P1-771)', async () => {
    setUp('interviewer');
    fake.interviews.mockResolvedValue([{ id: 'i1', interviewerUserId: ME, status: 'scorecard_due', createdAt: at }]);
    expect((await loadDesk())?.you).toMatchObject([{ kind: 'scorecard', since: at }]);
  });

  it("Scenario: another person's overdue scorecard is not on the desk, though the sidebar and Interviews count it", async () => {
    setUp('admin');
    fake.interviews.mockResolvedValue([{ interviewerUserId: OTHER, status: 'scorecard_due' }]);
    expect(kinds((await loadDesk())?.you)).not.toContain('scorecard');
    expect(fake.rows).toHaveBeenCalledWith(ctx, [], expect.any(Date));
  });

  it('Scenario: a scorecard is due by the one rule: a scheduled interview today is not, and two jobs with one title are told apart (AIV-P1-489)', async () => {
    setUp('recruiter');
    fake.jobs.mockResolvedValue([
      job('qa', 'QA Automation Engineer', 'collecting_evidence', 'Payments platform'),
      job('qa2', 'QA Automation Engineer', 'collecting_evidence', 'Core banking'),
    ]);
    fake.interviews.mockResolvedValue([
      { id: 'i1', interviewerUserId: ME, status: 'scorecard_due', scheduledAt: at },
      { id: 'i2', interviewerUserId: ME, status: 'scheduled', scheduledAt: at },
      { id: 'i3', interviewerUserId: ME, status: 'in_progress', scheduledAt: null },
    ]);
    fake.rows.mockImplementation(async (_ctx, mine) => mine.map((i) => ({ ...scorecard, ...(i as object) })));
    const desk = await loadDesk();
    const cards = (desk?.you ?? []).filter((i) => i.kind === 'scorecard');
    expect(cards.map((i) => i.key)).toEqual(['scorecard-i1', 'scorecard-i3']);
    expect(cards[0]).toMatchObject({ job: 'QA Automation Engineer · Payments platform' });
  });

  it('Scenario: a panel guest’s own scorecard is one card for the guest, and the primary interviewer’s is not theirs (AIV-P1-527)', async () => {
    setUp('interviewer');
    // The round holds the primary's interview and mine (the guest's); the contract hands each only their own.
    fake.interviews.mockResolvedValue([
      { interviewerUserId: ME, status: 'scorecard_due' },
      { interviewerUserId: OTHER, status: 'scorecard_due' },
    ]);
    const desk = await loadDesk();
    expect((desk?.you ?? []).filter((i) => i.kind === 'scorecard')).toHaveLength(1);
    expect(fake.rows).toHaveBeenCalledWith(
      expect.anything(),
      [{ interviewerUserId: ME, status: 'scorecard_due' }],
      expect.anything(),
    );
  });

  it('a request whose email bounced is its "Send again" card, not also waiting on proof', async () => {
    setUp('recruiter');
    fake.undelivered.mockResolvedValue([
      { requestId: 'r1', candidateId: 'ali', jobId: 'qa', failure: 'bounced', failedAt: at, message: 'Hi,' },
    ]);
    const desk = await loadDesk();
    expect(kinds(desk?.you)).toEqual(['interview', 'pack', 'triage', 'undelivered', 'scorecard']);
  });

  it('a rubric approval whose owner holds a title names the title, moving on its own', async () => {
    setUp('recruiter');
    fake.approvals.mockResolvedValue([approval(OTHER)]);
    const desk = await loadDesk();
    expect(desk?.others).toContainEqual(
      expect.objectContaining({ kind: 'approval', owner: { name: 'VP Engineering', titled: true } }),
    );
  });
});

const empty = (role = 'admin') => {
  setUp(role);
  fake.jobs.mockResolvedValue([]);
};

// AIV-P1-295: an empty "Your jobs" points to the member's own demo workspace, read from their memberships only.
describe('loadDesk: the demo workspace for an empty desk', () => {
  const OWN = { id: 'w1', name: 'Pilot Hiring Co', synthetic: false, status: 'active' };
  const MERIDIAN = { id: 'w-meridian', name: 'Meridian Talent', synthetic: true, status: 'active' };

  it("Scenario: An empty workspace points to the demo workspace, from the session user's memberships", async () => {
    empty();
    fake.memberships = { [ME]: [OWN, MERIDIAN] };
    const desk = await loadDesk();
    expect(desk?.jobs).toEqual([]);
    expect(desk?.demo).toEqual({ workspaceId: 'w-meridian', name: 'Meridian Talent' });
    expect(fake.listMyWorkspaces).toHaveBeenCalledExactlyOnceWith(ME);
  });

  // That the read lists only the user's own memberships (RLS member_own_read) is mutation-checked on PostgreSQL in
  // tests/integration workspaces.test.ts ("W3, with no membership for Nadia, is never returned").
  // SAFETY: mutation check: demo() called listMyWorkspaces with another user's id ('u-other') instead of the session
  // user's -> this test failed (Meridian Talent was offered)
  it('a user who is not a member of the demo workspace sees no line, though it exists for others', async () => {
    empty();
    fake.memberships = { [ME]: [OWN], [OTHER]: [MERIDIAN] };
    expect((await loadDesk())?.demo).toBeNull();
    expect(fake.listMyWorkspaces).toHaveBeenCalledExactlyOnceWith(ME);
  });

  it('nothing is looked up while the workspace has an open job, nor for an interviewer, who has no "Your jobs"', async () => {
    fake.memberships = { [ME]: [OWN, MERIDIAN] };
    setUp('recruiter');
    expect((await loadDesk())?.demo).toBeNull();
    empty('interviewer');
    expect((await loadDesk())?.demo).toBeNull();
    expect(fake.listMyWorkspaces).not.toHaveBeenCalled();
  });

  it('an open workspace that is itself synthetic points nowhere', async () => {
    empty();
    fake.openSynthetic = true;
    fake.memberships = { [ME]: [{ ...OWN, synthetic: true }, MERIDIAN] };
    expect((await loadDesk())?.demo).toBeNull();
  });
});

// AIV-P1-506: "Interviews per hire" is read for admins and recruiters only (`insights.view`) and never fails the desk.
describe('loadDesk interviews per hire', () => {
  const northStar = {
    baseline: { basis: 'baseline', value: 18, note: 'illustrative_baseline' },
    actual: { basis: 'observed', value: 12, sample: { n: 12, of: 1 }, note: 'small_sample' },
  };
  const passLine = { basis: 'baseline', value: 13.5 };

  it('hands the figures out with their basis and notes, not bare numbers', async () => {
    setUp('recruiter');
    fake.hires.mockResolvedValue({ northStar, passLine });
    expect((await loadDesk())?.hires).toEqual({
      status: 'ready',
      before: northStar.baseline,
      now: northStar.actual,
      target: passLine,
    });
  });

  it("AIV-P2-220: a recruiter in a group's figures are her group's jobs', and the card is told so", async () => {
    setUp('recruiter');
    fake.hires.mockResolvedValue({ northStar, passLine, groupJobsOnly: true });
    expect((await loadDesk())?.hires).toMatchObject({ status: 'ready', groupJobsOnly: true });
  });

  // SAFETY: mutation check: the role gate removed from hireCard -> this test failed (a hiring owner read the figures)
  it.each(['hiring_owner', 'interviewer'])('is not read for a %s', async (role) => {
    setUp(role);
    fake.hires.mockResolvedValue({ northStar, passLine });
    expect((await loadDesk())?.hires).toBeNull();
    expect(fake.hires).not.toHaveBeenCalled();
  });

  it('is an error state, with the rest of the desk, when the read throws', async () => {
    setUp('recruiter');
    fake.hires.mockRejectedValue(new Error('insights down'));
    const desk = await loadDesk();
    expect(desk?.hires).toEqual({ status: 'error' });
    expect(desk?.jobs).toHaveLength(1);
  });
});
