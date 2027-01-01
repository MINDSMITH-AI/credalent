import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPack, loadPackPreview, resultsIn } from './loadPack.ts';

// AIV-P2-010, AIV-P2-011: the pack page's reads, with the workspace context, decisions, jobs and intake faked. Their own checks are
// proven against PostgreSQL in tests/integration/src/decisions.test.ts. Synthetic cast and ids only.
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const [JOB, OTHER_JOB, PACK, V2] = [id(1), id(2), id(3), id(4)];
const at = new Date('2026-11-17T08:00:00.000Z');
const AYESHA = id(6);
const fake = vi.hoisted(() => ({
  hires: new Map<string, string>(),
  survivors: new Map<string, string>(),
  emailed: new Map<string, { status: 'sent' | 'failed' | 'bounced' | 'queued'; sendAfter?: Date | null }>(),
  workspace: true,
  ctx: {} as object,
  getPack: vi.fn(),
  listPacks: vi.fn(),
  header: vi.fn(),
  applicants: vi.fn(),
  getUser: vi.fn(),
  getWorkspace: vi.fn(),
  clientName: vi.fn(),
  approvedRubric: vi.fn(),
  snapshot: vi.fn(),
  latest: vi.fn(),
  ranking: vi.fn(),
  cvStatuses: vi.fn(),
  questions: vi.fn(),
  evidence: vi.fn(),
  inspected: vi.fn(),
  notNotes: vi.fn(),
  history: vi.fn(),
  interviews: vi.fn(),
  roundPlan: vi.fn(),
  scorecard: vi.fn(),
  recommendations: vi.fn(),
  ratings: vi.fn(async (): Promise<Record<string, { competencyId: string; rating: string }[]>> => ({})),
}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => Promise<unknown>) =>
    fake.workspace ? { value: await fn(fake.ctx) } : null,
  getWorkspaces: () => ({ getWorkspace: fake.getWorkspace }),
  clientName: fake.clientName,
}));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    getPack: fake.getPack,
    listPacks: fake.listPacks,
    listHiresForJobs: async () => fake.hires,
  }),
}));
vi.mock('@/server/people', () => ({ survivorsOf: async () => fake.survivors }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJobHeader: fake.header }),
  getApprovedRubricReads: () => ({ approvedRubric: fake.approvedRubric }),
}));
vi.mock('@/server/assessment', () => ({
  readSnapshotAsSystem: fake.snapshot,
  getAssessment: () => ({
    getLatestAssessment: fake.latest,
    listRanking: fake.ranking,
    getSuggestedQuestions: fake.questions,
    scoreHistory: fake.history,
  }),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    listInterviews: fake.interviews,
    getRoundPlan: fake.roundPlan,
    getScorecard: fake.scorecard,
    submittedRecommendations: fake.recommendations,
    submittedRatings: fake.ratings,
  }),
}));
vi.mock('@/server/evidence', () => ({
  readInspectedItemIds: fake.inspected,
  readItemIdsButNotes: fake.notNotes,
  getEvidence: () => ({ listCvStatuses: fake.cvStatuses, listEvidenceForCandidate: fake.evidence }),
}));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: fake.getUser }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.applicants }) }));
// AIV-P2-073: which members already have their decision email, and whose was not delivered.
vi.mock('@/server/notifications', () => ({ emailsByCause: async () => fake.emailed }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
}));

const SARA_FACTS = {
  notice: 30,
  salary: { minMinor: 3_500_000, maxMinor: 4_500_000, currency: 'AED' as const },
  location: 'Dubai',
  languages: ['English', 'Arabic'],
  availability: 'Weekdays after 4 pm',
};
const stored = (jobId = JOB) => ({
  id: PACK,
  jobId,
  name: 'Round 2 shortlist',
  rubricVersionId: V2,
  preparedAt: at,
  members: [{ candidateId: 'p1', backedScore: 68, upperBound: 84, addedBy: AYESHA, addedAt: at }],
  summaries: [],
  decisions: [] as { candidateId: string; decision: string; decidedBy: string; decidedAt: Date }[],
  hires: [] as { candidateId: string; recordedBy: string; recordedAt: Date }[],
  mayDecide: false,
  // AIV-P1-174: what the recruiter knows, by member.
  note: 'Huda needs a Sunday slot.',
  facts: [{ candidateId: 'p1', ...SARA_FACTS }],
  mayPrepare: true,
});
const [LLM, COST] = [id(10), id(11)];
const RUBRIC = {
  id: V2,
  competencies: [
    { id: LLM, name: 'LLM systems in production', weightPercent: 60, levelNeeded: 3, type: 'mandatory' },
    { id: COST, name: 'Cost and reliability', weightPercent: 40, levelNeeded: 2, type: 'desirable' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  fake.workspace = true;
  fake.emailed = new Map();
  fake.getPack.mockResolvedValue(stored());
  fake.getUser.mockResolvedValue({ id: AYESHA, email: 'ap@example.com', displayName: 'Ayesha Perera' });
  fake.header.mockResolvedValue({
    job: { title: 'Senior AI Engineer' },
    approved: { id: V2, version: 2, successStatement: 'Ships reliable AI features.' },
  });
  fake.applicants.mockResolvedValue([
    { personId: 'p1', displayName: 'Sara Al Qahtani' },
    { personId: 'p2', displayName: 'Arjun Menon' },
  ]);
  fake.approvedRubric.mockResolvedValue(RUBRIC);
  fake.clientName.mockResolvedValue(null);
  fake.latest.mockResolvedValue(null);
  fake.ranking.mockResolvedValue({
    status: 'ranked',
    rows: ['p1', 'p2'].map((candidateId) => ({ candidateId, notYetScored: false })),
  });
  fake.cvStatuses.mockResolvedValue([]);
  fake.questions.mockResolvedValue(null);
  fake.evidence.mockResolvedValue([]);
  fake.inspected.mockImplementation(async (_ctx: object, ids: string[]) => new Set(ids));
  fake.notNotes.mockImplementation(async (_ctx: object, ids: string[]) => new Set(ids));
  fake.history.mockResolvedValue([]);
  fake.interviews.mockResolvedValue([]);
  // As the interviews module answers a reader who neither ran the interview nor is an admin: no scorecard.
  fake.scorecard.mockResolvedValue({ canEdit: false, draft: null });
  fake.recommendations.mockResolvedValue({});
  fake.roundPlan.mockResolvedValue({ rounds: [{ name: null }, { name: null }, { name: null }], source: 'built_in' });
});

const joined = (candidateId: string, backedScore: number, upperBound: number) => ({
  candidateId,
  backedScore,
  upperBound,
  addedBy: AYESHA,
  addedAt: at,
});

const rated = (competencyId: string, rating: string) => ({
  competencyId,
  rating,
  from: null,
  to: null,
  note: 'Raw note: froze on the index question.',
});

const facts = (quote: string) => [{ itemId: null, label: 'Assessment', quote, claim: false }];

const cite = (itemId: string, label: string, quote: string) => ({ itemId, label, quote, claim: false });

const person = (personId: string, stage = 'assessing') => ({ personId, displayName: personId, stage });

describe('loadPack', () => {
  // AIV-P1-287 "Current scores beside the snapshot", "Interview results on the card", "Round wording follows the plan".
  it("Sara's Round 1 scorecard raised her from 0 to 31: the card reads both, the cause, the scorecard, and Round 2 next", async () => {
    const SNAP = id(30);
    const R1 = id(31);
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [
        { candidateId: 'p1', assessmentId: SNAP, backedScore: 0, upperBound: 67, addedBy: AYESHA, addedAt: at },
      ],
    });
    fake.latest.mockResolvedValue({ id: id(32), rubricVersionId: V2, backedScore: 31, upperBound: 70 });
    fake.history.mockResolvedValue([
      // A later re-assessment that changed nothing is not the cause.
      { kind: 'assessed', at, actorId: null, from: 31, to: 31, cause: 'evidence', count: 1 },
      { kind: 'interview', interviewId: R1, at, actorId: AYESHA, from: 0, to: 31, changes: [] },
    ]);
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed'
        ? [
            {
              id: R1,
              jobId: JOB,
              candidateId: 'p1',
              round: 1,
              roundName: null,
              status: 'completed',
              interviewerUserId: AYESHA,
            },
            // Another job's interview is not this pack's.
            {
              id: id(33),
              jobId: OTHER_JOB,
              candidateId: 'p1',
              round: 2,
              roundName: null,
              status: 'completed',
              interviewerUserId: AYESHA,
            },
            // Another candidate's later round on this job is not the pack's next round.
            {
              id: id(34),
              jobId: JOB,
              candidateId: 'p9',
              round: 3,
              roundName: null,
              status: 'completed',
              interviewerUserId: AYESHA,
            },
          ]
        : // Sara's Round 2 is planned, not held: Advance still names Round 2.
          [{ id: id(35), jobId: JOB, candidateId: 'p1', round: 2, roundName: null, status: 'to_schedule' }],
    );
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[0]).toMatchObject({
      backedScore: 0,
      now: { backedScore: 31, cause: { kind: 'interview', round: 1, roundName: null } },
      scorecards: [{ interviewId: R1, round: 1, roundName: null, by: 'Ayesha Perera', recommendation: null }],
    });
    expect(page !== 'notFound' && page?.nextRound).toEqual({ n: 2, name: null });
  });

  // AIV-P1-287 "Interview results on the card", decision of 6 Dec 2026: each scorecard's own recommendation, only for a
  // reader the interviews module lets see that scorecard (its interviewer or an admin), never in the shared view.
  // SAFETY: mutation check: passed `scorecards` through to readPreview's members -> this test failed (the hiring
  // owner's and client's view carried the recommendation)
  it("each scorecard's recommendation as getScorecard returns it to the reader, and never in the shared view", async () => {
    // A reader who may not prepare the pack (a hiring owner, or an interviewer on the job).
    fake.getPack.mockResolvedValue({ ...stored(), mayPrepare: false });
    const [MINE, THEIRS] = [id(36), id(37)];
    const held = (interviewId: string, interviewerUserId: string) => ({
      id: interviewId,
      jobId: JOB,
      candidateId: 'p1',
      round: 1,
      roundName: null,
      status: 'completed',
      interviewerUserId,
    });
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed' ? [held(MINE, AYESHA), held(THEIRS, id(38))] : [],
    );
    fake.scorecard.mockImplementation(async (_ctx: object, interviewId: string) => ({
      canEdit: false,
      draft: interviewId === MINE ? { competencies: [], recommendation: 'more_evidence' } : null,
    }));
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[0]?.scorecards.map((s) => s.recommendation)).toEqual([
      'more_evidence',
      null,
    ]);
    expect(fake.scorecard).toHaveBeenCalledWith(fake.ctx, MINE);
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview !== 'notFound' && preview?.members[0]).not.toHaveProperty('scorecards');
    expect(JSON.stringify(preview)).not.toContain('more_evidence');
  });

  // AIV-P1-471: a recruiter sees every submitted scorecard's recommendation beside Credalent's suggestion.
  // SAFETY: mutation check: read recommendations only through getScorecard -> this test failed (null for the recruiter)
  it("an admin or recruiter reads every submitted scorecard's recommendation on the job", async () => {
    const [ONE, TWO] = [id(36), id(37)];
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed'
        ? [ONE, TWO].map((interviewId) => ({
            id: interviewId,
            jobId: JOB,
            candidateId: 'p1',
            round: 1,
            roundName: null,
            status: 'completed',
            interviewerUserId: id(38),
          }))
        : [],
    );
    fake.recommendations.mockResolvedValue({ [ONE]: 'shortlist' });
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[0]?.scorecards.map((s) => s.recommendation)).toEqual([
      'shortlist',
      null,
    ]);
    expect(fake.recommendations).toHaveBeenCalledWith(fake.ctx, JOB);
    expect(fake.scorecard).not.toHaveBeenCalled();
    // A recruiter makes the share links: the shared view still carries no recommendation.
    expect(JSON.stringify(await loadPackPreview(JOB, PACK))).not.toContain('"shortlist"');
  });

  // AIV-P1-785: what the interviews found, the interview as a level's source, and the second-source share.
  it('names each rating with its round for the client, the interview behind a level, and no note, name or recommendation', async () => {
    const [R1, R2] = [id(36), id(37)];
    const held = (interviewId: string, round: number) => ({
      id: interviewId,
      jobId: JOB,
      candidateId: 'p1',
      round,
      roundName: null,
      status: 'completed',
      interviewerUserId: AYESHA,
    });
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed' ? [held(R1, 1), held(R2, 2)] : [],
    );
    fake.recommendations.mockResolvedValue({ [R2]: 'not_recommended' });
    fake.history.mockResolvedValue([
      {
        kind: 'interview',
        interviewId: R2,
        at,
        actorId: AYESHA,
        from: 31,
        to: 31,
        changes: [rated(LLM, 'not_shown'), rated(COST, 'clearly_shown')],
      },
      {
        kind: 'interview',
        interviewId: R1,
        at,
        actorId: AYESHA,
        from: 0,
        to: 31,
        changes: [rated(LLM, 'clearly_shown')],
      },
    ]);
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [{ ...joined('p1', 40, 60), assessmentId: id(12) }],
      summaries: [
        {
          candidateId: 'p1',
          summary: {
            strengths: [
              { text: 'Cost control is clear.', citations: facts('Cost and reliability, 40% of the weight') },
              { text: 'The need is met.', citations: facts('Work meets the need on 40%') },
            ],
            risks: [],
            round1: null,
            recommendation: { action: 'hold', focus: null, citations: facts('Work meets the need on 40%') },
          },
        },
      ],
    });
    // The interview's own id is no evidence item.
    fake.notNotes.mockResolvedValue(new Set());
    fake.snapshot.mockResolvedValue({
      competencies: [
        { competencyId: LLM, weightPercent: 60, levelNeeded: 3, verifiedLevel: 0, proven: { level: 0, itemIds: [] } },
        {
          competencyId: COST,
          weightPercent: 40,
          levelNeeded: 2,
          verifiedLevel: 0,
          proven: { level: 2, itemIds: [R2] },
        },
      ],
    });
    const preview = await loadPackPreview(JOB, PACK);
    if (!preview || preview === 'notFound') throw new Error('The preview did not load.');
    const [sara] = preview.members;
    expect(sara?.findings).toEqual([
      { competency: 'LLM systems in production', rating: 'clearly_shown', round: 1, roundName: null },
      { competency: 'Cost and reliability', rating: 'clearly_shown', round: 2, roundName: null },
      { competency: 'LLM systems in production', rating: 'not_shown', round: 2, roundName: null },
    ]);
    expect(sara).toMatchObject({ interviewed: true, countsInterviews: true, verified: 0 });
    expect(
      sara?.summary?.status === 'ready' && sara.summary.summary.strengths.map((s) => s.citations.map((c) => c.label)),
    ).toEqual([['Round 2 interview'], ['Assessment']]);
    // SAFETY: mutation check: passed each step's changes (with their notes) on as findings -> this test failed
    const json = JSON.stringify(preview);
    for (const secret of ['Raw note', 'not_recommended', '@', AYESHA]) expect(json).not.toContain(secret);
    // With no summary, the level's own row names the interview.
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [{ ...joined('p1', 40, 60), assessmentId: id(12) }],
      summaries: [{ candidateId: 'p1', summary: null }],
    });
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[0]?.summary).toMatchObject({
      status: 'unavailable',
      strengths: [{ name: 'Cost and reliability', interview: 'Round 2 interview' }],
      risks: [expect.not.objectContaining({ interview: expect.anything() })],
    });
  });

  // AIV-P1-785: outside the job's recruiters a summary shows its sources by label.
  it('the client’s and the hiring owner’s summary shows sources by label, quoting only what may be quoted', async () => {
    const [NOTE, WORK] = [id(50), id(51)];
    const note = cite(NOTE, "Interviewer's scorecard, 26 Nov", 'Synthetic note: slow start, then good.');
    const pack = {
      ...stored(),
      summaries: [
        {
          candidateId: 'p1',
          summary: {
            strengths: [{ text: 'Built it.', citations: [cite(WORK, 'payments-qa', 'authored 212 commits'), note] }],
            risks: [{ text: 'A gap.', citations: [note] }],
            round1: { text: 'She defended the design.', citations: [note] },
            recommendation: {
              action: 'advance',
              focus: null,
              citations: [{ ...note, itemId: null, label: 'Round 1 interviewer recommendation' }],
            },
          },
        },
      ],
    };
    fake.getPack.mockResolvedValue(pack);
    fake.notNotes.mockImplementation(async (_ctx: object, ids: string[]) => new Set(ids.filter((i) => i !== NOTE)));
    // SAFETY: mutation check: left membersBySource out of readPreview -> this test failed (the note's words in the view)
    const preview = JSON.stringify(await loadPackPreview(JOB, PACK));
    // SAFETY: mutation check: returned the members as they are to a reader who may not prepare -> this test failed
    fake.getPack.mockResolvedValue({ ...pack, mayPrepare: false });
    const owner = JSON.stringify(await loadPack(JOB, PACK));
    for (const read of [preview, owner]) {
      expect(read).not.toContain('Synthetic note');
      expect(read).toContain("Interviewer's scorecard, 26 Nov");
      expect(read).toContain('authored 212 commits');
    }
    // The job's recruiter still reads it on the pack page.
    fake.getPack.mockResolvedValue(pack);
    expect(JSON.stringify(await loadPack(JOB, PACK))).toContain('Synthetic note');
  });

  // AIV-P1-785: a level both work and an interview back is not the interview's alone, and the score's basis is the snapshot's.
  it('keeps the assessment as the source of a level work backs too, and counts only interviews held by joining', async () => {
    const [R1, WORK] = [id(36), id(51)];
    const later = new Date(at.getTime() + 86_400_000);
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed'
        ? [{ id: R1, jobId: JOB, candidateId: 'p1', round: 1, roundName: null, interviewerUserId: AYESHA }]
        : [],
    );
    fake.history.mockResolvedValue([
      { kind: 'interview', interviewId: R1, at: later, actorId: AYESHA, from: 0, to: 31, changes: [] },
    ]);
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [{ ...joined('p1', 40, 60), assessmentId: id(12) }],
      summaries: [{ candidateId: 'p1', summary: null }],
    });
    fake.notNotes.mockResolvedValue(new Set([WORK]));
    fake.snapshot.mockResolvedValue({
      competencies: [
        { competencyId: LLM, weightPercent: 60, levelNeeded: 3, proven: { level: 3, itemIds: [WORK, R1] } },
        { competencyId: COST, weightPercent: 40, levelNeeded: 2, proven: { level: 2, itemIds: [R1, id(52)] } },
      ],
    });
    const page = await loadPack(JOB, PACK);
    if (!page || page === 'notFound') throw new Error('The pack did not load.');
    const [sara] = page.members;
    expect(sara?.countsInterviews).toBe(false);
    expect(sara?.summary?.status === 'unavailable' && sara.summary.strengths.map((r) => [r.name, r.interview])).toEqual(
      [
        ['LLM systems in production', undefined],
        ['Cost and reliability', 'Round 1 interview'],
      ],
    );
  });

  // AIV-P1-785 (F136): "Hire" from a submitted Round 2 scorecard on, and once recorded it is what the pack says.
  it('offers Hire after Round 2, not after Round 1, and a hired person reads Hire, never the next round', async () => {
    const after = async (round: number) => {
      fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
        filter === 'completed'
          ? [
              {
                id: id(36),
                jobId: JOB,
                candidateId: 'p1',
                round,
                roundName: null,
                interviewerUserId: AYESHA,
                scheduledAt: at,
              },
            ]
          : [],
      );
      const page = await loadPack(JOB, PACK);
      if (!page || page === 'notFound') throw new Error('The pack did not load.');
      return page.members[0];
    };
    expect([(await after(1))?.mayHire, (await after(2))?.mayHire]).toEqual([false, true]);
    fake.getPack.mockResolvedValue({
      ...stored(),
      decisions: [{ candidateId: 'p1', decision: 'advance', decidedBy: AYESHA, decidedAt: at }],
      hires: [{ candidateId: 'p1', recordedBy: AYESHA, recordedAt: at }],
    });
    expect(await after(2)).toMatchObject({ decision: 'hire', mayHire: false });
  });

  // AIV-P1-785: why each person was decided on is the audit trail's alone (owner, 31 Dec 2026).
  // SAFETY: mutation check: put the decision's note on every page member -> this test failed (the reason in all three)
  it('gives the recorded reasons to no page, client view or results report', async () => {
    fake.getPack.mockResolvedValue({
      ...stored(),
      decisions: [{ candidateId: 'p1', decision: 'advance', decidedBy: AYESHA, decidedAt: at, note: 'Why advanced' }],
      hires: [{ candidateId: 'p1', recordedBy: AYESHA, recordedAt: at, note: 'Why hired' }],
    });
    const read = [
      await loadPack(JOB, PACK),
      await loadPackPreview(JOB, PACK),
      await resultsIn(fake.ctx as never, JOB, PACK),
    ];
    expect(read.map((p) => p && p !== 'notFound' && p.members[0]?.decision)).toEqual(['hire', 'hire', 'hire']);
    expect(JSON.stringify(read)).not.toMatch(/Why (advanced|hired)/);
  });

  // AIV-P1-774: scored before its time, the interview is listed as ongoing and its recommendation is not counted.
  it('says which rounds were scored before their time, once each, and counts none of them', async () => {
    const early = (interviewId: string) => ({
      id: interviewId,
      jobId: JOB,
      candidateId: 'p1',
      round: 1,
      roundName: null,
      status: 'scheduled',
      scorecardEarly: true,
      interviewerUserId: id(38),
    });
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'ongoing' ? [early(id(36)), early(id(37))] : [],
    );
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[0]).toMatchObject({
      scorecards: [],
      early: [{ round: 1, roundName: null }],
    });
  });

  it('the pack with the job, its scoring guide version, each member by name, and how many others stay in the ranking', async () => {
    expect(await loadPack(JOB, PACK)).toEqual({
      jobId: JOB,
      packId: PACK,
      name: 'Round 2 shortlist',
      job: 'Senior AI Engineer',
      client: null,
      preparedAt: at,
      rubricVersion: 2,
      role: {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          { name: 'LLM systems in production', weightPercent: 60 },
          { name: 'Cost and reliability', weightPercent: 40 },
        ],
        // AIV-P1-287: the mandatory competencies with their level needed.
        mustHaves: [{ name: 'LLM systems in production', levelNeeded: 3 }],
      },
      members: [
        {
          candidateId: 'p1',
          name: 'Sara Al Qahtani',
          backedScore: 68,
          upperBound: 84,
          added: { by: 'Ayesha Perera', at },
          summary: { status: 'preparing' },
          decision: null,
          facts: SARA_FACTS,
          mayHire: false,
          early: [],
          scorecards: [],
          findings: [],
          countsInterviews: false,
          now: null,
        },
      ],
      note: 'Huda needs a Sunday slot.',
      mayPrepare: true,
      others: 1,
      mayDecide: false,
      decided: null,
      hires: [],
      // The built-in rounds and no interview yet: "Advance to the next stage" (AIV-P1-287).
      nextRound: null,
      // The fake context is no admin: the branding chip does not link to Settings (AIV-P1-551).
      mayBrand: false,
    });
    expect(fake.getUser).toHaveBeenCalledWith(AYESHA);
  });

  // AIV-P1-799 (R6). mutation check: counted every applicant less the pack's size, as it was -> this test failed (4)
  it('the others are those who can still join a later pack: not hired, removed or already in this one', async () => {
    fake.applicants.mockResolvedValue([
      person('now-p1'),
      person('p2'),
      person('hired', 'round2_shortlist'),
      person('gone', 'removed'),
      person('left', 'withdrawn'),
    ]);
    fake.hires = new Map([[JOB, 'hired']]);
    // The member was merged since: they are named and counted as who they are now.
    fake.survivors = new Map([['p1', 'now-p1']]);
    try {
      expect(await loadPack(JOB, PACK)).toMatchObject({ others: 1, members: [{ candidateId: 'p1', name: 'now-p1' }] });
    } finally {
      fake.hires = new Map();
      fake.survivors = new Map();
    }
  });

  // AIV-P1-801: an interview keeps the record it was held on, and the pack holds who that record is now.
  // SAFETY: mutation check: matched interviews to members by the stored id alone -> this test failed (no finding)
  it('someone merged after their interview keeps its scorecard and every rating on it', async () => {
    fake.getPack.mockResolvedValue(stored());
    fake.survivors = new Map([['before-merge', 'p1']]);
    const held = { jobId: JOB, round: 1, roundName: null, interviewerUserId: AYESHA, createdAt: at };
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed' ? [{ ...held, id: id(41), candidateId: 'before-merge', status: 'completed' }] : [],
    );
    fake.ratings.mockResolvedValue({
      [id(41)]: [
        { competencyId: COST, rating: 'partly_shown' },
        { competencyId: LLM, rating: 'not_shown' },
      ],
    });
    try {
      const pack = await loadPack(JOB, PACK);
      expect(pack).toMatchObject({
        members: [
          {
            candidateId: 'p1',
            scorecards: [{ round: 1 }],
            findings: [{ rating: 'partly_shown' }, { rating: 'not_shown' }],
          },
        ],
      });
    } finally {
      fake.survivors = new Map();
      fake.ratings.mockResolvedValue({});
    }
  });

  // AIV-P1-287: a recorded "Advance to Round 2" keeps its name once Round 2 is held, and the shared view names it too.
  it('a decided pack names the round after the interviews planned by its decision, not one held since', async () => {
    const decidedAt = new Date('2026-12-06T09:00:00.000Z');
    fake.getPack.mockResolvedValue({
      ...stored(),
      decisions: [{ candidateId: 'p1', decision: 'advance', decidedBy: AYESHA, decidedAt }],
    });
    const held = (n: number, createdAt: Date) => ({
      id: id(40 + n),
      jobId: JOB,
      candidateId: 'p1',
      round: n,
      roundName: null,
      status: 'completed',
      interviewerUserId: AYESHA,
      createdAt,
    });
    fake.interviews.mockImplementation(async (_ctx: object, filter: string) =>
      filter === 'completed'
        ? [held(1, new Date('2026-12-01T09:00:00.000Z')), held(2, new Date('2026-12-08T09:00:00.000Z'))]
        : [],
    );
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.nextRound).toEqual({ n: 2, name: null });
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview !== 'notFound' && preview?.nextRound).toEqual({ n: 2, name: null });
  });

  // AIV-P1-165 section 13: the cards read in order of evidence score, and an agency's pack names the job's client.
  it('orders the members by evidence score, highest first, and names the client of an agency job', async () => {
    const CLIENT = id(9);
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [joined('maria', 31, 69), joined('priya', 49, 77), joined('daniel', 55, 78)],
    });
    fake.header.mockResolvedValue({
      job: { title: 'Senior Product Manager, Payments', clientId: CLIENT },
      approved: null,
    });
    fake.clientName.mockResolvedValue('Falcon Pay');
    const page = await loadPack(JOB, PACK);
    if (!page || page === 'notFound') throw new Error('The pack did not load.');
    expect(page.members.map((m) => m.candidateId)).toEqual(['daniel', 'priya', 'maria']);
    expect(page.client).toBe('Falcon Pay');
    expect(fake.clientName).toHaveBeenCalledWith(fake.ctx, CLIENT);
    expect((await loadPackPreview(JOB, PACK)) as object).toMatchObject({ preparedFor: 'Falcon Pay' });
  });

  // AIV-P2-012: "Already decided": the decisions are shown read-only with who recorded them and when.
  it('a decided pack: each member with their decision, and who recorded the decisions and when', async () => {
    const HASSAN = id(8);
    const decidedAt = new Date('2026-11-18T09:30:00.000Z');
    fake.getPack.mockResolvedValue({
      ...stored(),
      mayDecide: true,
      decisions: [{ candidateId: 'p1', decision: 'advance', decidedBy: HASSAN, decidedAt }],
    });
    fake.getUser.mockImplementation(async (userId: string) =>
      userId === HASSAN ? { id: HASSAN, email: 'hassan@example.com', displayName: 'Hassan Haddad' } : null,
    );
    const page = await loadPack(JOB, PACK);
    expect(
      page !== 'notFound' && page && [page.mayDecide, page.decided, page.members[0]?.decision, page.emailed],
    ).toEqual([true, { by: 'Hassan Haddad', at: decidedAt }, 'advance', []]);
    // One email sent, one failed, one bounced: all have theirs, and the two not delivered are counted apart (AIV-P2-073).
    fake.emailed = new Map([
      ['a', { status: 'sent' }],
      ['b', { status: 'bounced' }],
      ['c', { status: 'failed' }],
    ]);
    const again = await loadPack(JOB, PACK);
    expect(again !== 'notFound' && again && [again.emailed, again.notDelivered]).toEqual([
      ['a', 'b', 'c'],
      ['b', 'c'],
    ]);
    // AIV-P2-075: one scheduled for tomorrow is counted apart, never as sent.
    fake.emailed = new Map([['d', { status: 'queued', sendAfter: new Date('2026-11-19T05:00:00.000Z') }]]);
    const later = await loadPack(JOB, PACK);
    expect(later !== 'notFound' && later && later.scheduled).toEqual(['d']);
  });

  // SAFETY: mutation check: used the page's `decided` (email fallback) in the preview -> this test failed (an address in the view)
  it('AIV-P1-218: the shared view carries each decision and the recorder by display name, never an address', async () => {
    const ZAID = id(8);
    const decidedAt = new Date('2026-12-04T09:30:00.000Z');
    fake.getPack.mockResolvedValue({
      ...stored(),
      decisions: [{ candidateId: 'p1', decision: 'hold', decidedBy: ZAID, decidedAt }],
    });
    fake.getUser.mockImplementation(async (userId: string) =>
      userId === ZAID ? { id: ZAID, email: 'zaid@example.com', displayName: null } : null,
    );
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview !== 'notFound' && preview && [preview.decided, preview.members[0]?.decision]).toEqual([
      { by: null, at: decidedAt },
      'hold',
    ]);
    expect(JSON.stringify(preview)).not.toContain('@example.com');
  });

  it('who added a member: a masked email with no display name, never the login; no line once the account is gone, nor on older members', async () => {
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [
        { candidateId: 'p1', backedScore: 68, upperBound: 84, addedBy: AYESHA, addedAt: at },
        { candidateId: 'p2', backedScore: 64, upperBound: 76, addedBy: id(7), addedAt: at },
        { candidateId: 'p3', backedScore: 60, upperBound: 76, addedBy: null, addedAt: null },
      ],
    });
    fake.getUser.mockImplementation(async (userId: string) =>
      userId === AYESHA ? { id: AYESHA, email: 'ap@example.com', displayName: null } : null,
    );
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members.map((m) => m.added)).toEqual([
      { by: 'a***@example.com', at },
      null,
      null,
    ]);
  });

  // AIV-P1-551: only an admin saves branding, so only an admin's chip links to Settings.
  it('an admin may change the branding; anyone else may not', async () => {
    const ctx = fake.ctx;
    fake.ctx = { role: 'admin' };
    try {
      expect(await loadPack(JOB, PACK)).toMatchObject({ mayBrand: true });
    } finally {
      fake.ctx = ctx;
    }
    expect(await loadPack(JOB, PACK)).toMatchObject({ mayBrand: false });
  });

  it('no scoring guide version, role or weights once the job has approved another', async () => {
    fake.header.mockResolvedValue({ job: { title: 'Senior AI Engineer' }, approved: { id: id(9), version: 3 } });
    fake.approvedRubric.mockResolvedValue({ ...RUBRIC, id: id(9) });
    expect(await loadPack(JOB, PACK)).toMatchObject({ rubricVersion: null, role: null });
  });

  // SAFETY: mutation check: removed the `pack?.jobId !== jobId` check from loadPack -> this test failed (the pack was returned)
  it("a pack of another job under this job's address is not found, and nothing else is read", async () => {
    fake.getPack.mockResolvedValue(stored(OTHER_JOB));
    expect(await loadPack(JOB, PACK)).toBe('notFound');
    expect(fake.applicants).not.toHaveBeenCalled();
  });

  it('a missing pack, or a malformed id, is not found', async () => {
    fake.getPack.mockResolvedValue(null);
    expect(await loadPack(JOB, PACK)).toBe('notFound');
    fake.getPack.mockClear();
    expect(await loadPack('not-a-uuid', PACK)).toBe('notFound');
    expect(await loadPack(JOB, 'not-a-uuid')).toBe('notFound');
    expect(fake.getPack).not.toHaveBeenCalled();
  });

  it('an interviewer gets the 403 page; no workspace is null', async () => {
    fake.getPack.mockRejectedValue(new ForbiddenError());
    await expect(loadPack(JOB, PACK)).rejects.toThrow('403');
    fake.workspace = false;
    expect(await loadPack(JOB, PACK)).toBeNull();
  });
});

/** A stored suggested question citing `itemId` (null: the job's scoring guide). */
const question = (text: string, itemId: string | null) => ({
  text,
  strongAnswer: 'Names the eval set.',
  weakAnswer: 'Stays general.',
  citations: [{ itemId, quote: 'raised answer accuracy' }],
});

describe('card text (AIV-P2-011) and loadPackPreview (AIV-P1-116)', () => {
  const [SNAP_SARA, SNAP_ARJUN] = [id(12), id(13)];
  const result = (proven: number, claimed: number, needed: number, competencyId: string, weightPercent: number) => ({
    competencyId,
    weightPercent,
    levelNeeded: needed,
    mandatory: true,
    proven: proven === 0 ? { level: 0, itemIds: [] } : { level: proven, itemIds: [id(20)] },
    claimedLevel: claimed,
    claimItemIds: [],
  });
  const summary = {
    strengths: [
      {
        text: 'The candidate authored 412 of 460 commits.',
        citations: [{ itemId: id(20), label: 'llm-eval-harness', quote: 'authored 412 of 460 commits', claim: false }],
      },
    ],
    risks: [],
    round1: null,
    recommendation: {
      action: 'advance',
      focus: null,
      citations: [{ itemId: null, label: 'Assessment', quote: 'Work meets', claim: false }],
    },
  };
  const summaryRow = (candidateId: string, ready: boolean) => ({
    candidateId,
    status: ready ? 'ready' : 'unavailable',
    promptVersion: ready ? 'decisions.summariseMember@1' : null,
    summary: ready ? summary : null,
  });

  beforeEach(() => {
    fake.getPack.mockResolvedValue({
      ...stored(),
      members: [
        { candidateId: 'p1', assessmentId: SNAP_SARA, backedScore: 68, upperBound: 84, addedBy: null, addedAt: null },
        { candidateId: 'p2', assessmentId: SNAP_ARJUN, backedScore: 64, upperBound: 76, addedBy: null, addedAt: null },
      ],
      summaries: [summaryRow('p1', true), summaryRow('p2', false)],
    });
    fake.getWorkspace.mockResolvedValue({ name: 'Gulf Talent Partners' });
    fake.snapshot.mockImplementation(async (_ctx: object, assessmentId: string) => ({
      id: assessmentId,
      competencies: [result(4, 4, 3, LLM, 60), result(1, 4, 2, COST, 40)],
    }));
    // Sara's latest result is the one she joined with; Arjun has been assessed again since.
    fake.latest.mockImplementation(async (_ctx: object, candidateId: string) => ({
      id: candidateId === 'p1' ? SNAP_SARA : id(14),
      competencies: [result(4, 4, 3, LLM, 60), result(1, 4, 2, COST, 40)],
    }));
    fake.cvStatuses.mockResolvedValue([
      { candidateId: 'p1', cv: { sourceId: id(16), fileId: null, status: 'parsed' }, mappingFailed: null },
      { candidateId: 'p2', cv: { sourceId: id(17), fileId: null, status: 'read' }, mappingFailed: 'failed' },
      { candidateId: 'p3', cv: { sourceId: id(18), fileId: null, status: 'pending' }, mappingFailed: null },
      { candidateId: 'p4', cv: null, mappingFailed: null },
    ]);
  });

  // SAFETY: mutation check: kept the latest result's levels without comparing its id to the member's -> this test failed
  it("the workspace's name, the pack, and per member the stored cited summary, or the assessment's own levels when it is unavailable; no model is called", async () => {
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview).toEqual({
      workspace: 'Gulf Talent Partners',
      name: 'Round 2 shortlist',
      job: 'Senior AI Engineer',
      preparedFor: null,
      preparedAt: at,
      note: 'Huda needs a Sunday slot.',
      decided: null,
      nextRound: null,
      competencies: [
        { competencyId: LLM, name: 'LLM systems in production', weightPercent: 60, needed: 3, required: true },
        { competencyId: COST, name: 'Cost and reliability', weightPercent: 40, needed: 2, required: false },
      ],
      counts: { cvsRead: 2, assessed: 2, asOf: expect.any(Date) },
      members: [
        {
          candidateId: 'p1',
          name: 'Sara Al Qahtani',
          backedScore: 68,
          upperBound: 84,
          // The assessment's own words are never quoted on the page, so they do not leave the server either.
          summary: {
            status: 'ready',
            summary: {
              ...summary,
              recommendation: {
                ...summary.recommendation,
                citations: summary.recommendation.citations.map((c) => ({ ...c, quote: '' })),
              },
            },
          },
          facts: SARA_FACTS,
          levels: [
            { competencyId: LLM, name: 'LLM systems in production', proven: 4, claimed: 4, needed: 3 },
            { competencyId: COST, name: 'Cost and reliability', proven: 1, claimed: 4, needed: 2 },
          ],
          questions: { status: 'not_suggested' },
          decision: null,
          findings: [],
          countsInterviews: false,
          interviewed: false,
          verified: null,
        },
        {
          candidateId: 'p2',
          name: 'Arjun Menon',
          backedScore: 64,
          upperBound: 76,
          facts: null,
          summary: {
            status: 'unavailable',
            strengths: [{ competencyId: LLM, name: 'LLM systems in production', proven: 4, claimed: 4, needed: 3 }],
            risks: [{ competencyId: COST, name: 'Cost and reliability', proven: 1, claimed: 4, needed: 2 }],
          },
          // Assessed again since he joined: "Not yet available" in his column.
          levels: null,
          questions: { status: 'not_suggested' },
          decision: null,
          findings: [],
          countsInterviews: false,
          interviewed: false,
          verified: null,
        },
      ],
    });
    // The counts and levels are this job's, for the pack's members only.
    expect(fake.ranking).toHaveBeenCalledWith(fake.ctx, JOB);
    expect(fake.cvStatuses).toHaveBeenCalledWith(fake.ctx, JOB, ['p1', 'p2']);
    // Once for the page's current scores (AIV-P1-287), once for the preview's levels.
    expect(fake.latest.mock.calls.map(([, c, j]) => [c, j])).toEqual([
      ['p1', JOB],
      ['p2', JOB],
      ['p1', JOB],
      ['p2', JOB],
    ]);
    // The unavailable member's snapshot for its levels, then each one's for the second-source share (AIV-P1-785).
    expect(fake.snapshot.mock.calls.map(([, assessmentId]) => assessmentId)).toEqual([
      SNAP_ARJUN,
      SNAP_SARA,
      SNAP_ARJUN,
    ]);
  });

  it("a replaced member's levels are not shown, nor a member the reader may no longer see, nor any once the rubric moved on", async () => {
    fake.latest.mockImplementation(async (_ctx: object, candidateId: string) => {
      if (candidateId === 'p2') throw new ForbiddenError();
      return { id: SNAP_SARA, competencies: [result(4, 4, 3, LLM, 60)] };
    });
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview !== 'notFound' && preview?.members.map((m) => m.levels?.length ?? null)).toEqual([1, null]);
    fake.approvedRubric.mockResolvedValue({ ...RUBRIC, id: id(15) });
    fake.latest.mockClear();
    const moved = await loadPackPreview(JOB, PACK);
    expect(moved !== 'notFound' && [moved?.competencies, moved?.members.map((m) => m.levels)]).toEqual([
      null,
      [null, null],
    ]);
    expect(fake.latest).not.toHaveBeenCalled();
  });

  it("AIV-P1-176: each member's stored questions, read only, up to 3 with their sources' names; stale ones not shown", async () => {
    fake.questions.mockImplementation(async (_ctx: object, candidateId: string) =>
      candidateId === 'p1'
        ? {
            status: 'suggested',
            resultId: SNAP_SARA,
            stale: false,
            suggestedAt: at,
            gaps: [
              { competencyId: COST, questions: [question('How did you cut cost?', id(21)), question('And?', null)] },
              { competencyId: LLM, questions: [question('Which model?', id(21)), question('Fourth?', id(21))] },
            ],
          }
        : { status: 'suggested', resultId: id(14), stale: true, suggestedAt: at, gaps: [] },
    );
    fake.evidence.mockResolvedValue([
      { id: id(21), source: { kind: 'cv', label: 'CV', url: null }, excerptSpan: 'page 1', strength: 'claim' },
    ]);
    const preview = await loadPackPreview(JOB, PACK);
    expect(preview !== 'notFound' && preview?.members.map((m) => m.questions)).toEqual([
      {
        status: 'suggested',
        questions: [
          { text: 'How did you cut cost?', sources: ['CV, page 1'] },
          { text: 'And?', sources: [null] },
          { text: 'Which model?', sources: ['CV, page 1'] },
        ],
      },
      { status: 'stale' },
    ]);
    // For this job, for the pack's members only; the evidence only for the current set, never a model call.
    expect(fake.questions.mock.calls.map(([, c, j]) => [c, j])).toEqual([
      ['p1', JOB],
      ['p2', JOB],
    ]);
    expect(fake.evidence.mock.calls.map(([, c, j]) => [c, j])).toEqual([['p1', JOB]]);
    // A member the reader may no longer see: none asked for yet, as with no snapshot.
    fake.questions.mockRejectedValue(new ForbiddenError());
    const hidden = await loadPackPreview(JOB, PACK);
    expect(hidden !== 'notFound' && hidden?.members.map((m) => m.questions.status)).toEqual([
      'not_suggested',
      'not_suggested',
    ]);
  });

  it('"Prepared for": an in-house job names its hiring owner; an agency job its client, never its owner', async () => {
    const HASSAN = id(8);
    fake.header.mockResolvedValue({ job: { title: 'Senior AI Engineer', hiringOwnerUserId: HASSAN }, approved: null });
    fake.getUser.mockResolvedValue({ id: HASSAN, email: 'hassan@example.com', displayName: 'Hassan Barakat' });
    expect(await loadPackPreview(JOB, PACK)).toMatchObject({ preparedFor: 'Hassan Barakat' });
    fake.header.mockResolvedValue({
      job: { title: 'Senior AI Engineer', hiringOwnerUserId: HASSAN, clientId: id(9) },
      approved: null,
    });
    expect(await loadPackPreview(JOB, PACK)).toMatchObject({ preparedFor: null });
  });

  it('a member with no summary stored yet is "preparing", and nothing is read for it', async () => {
    fake.getPack.mockResolvedValue({ ...(await fake.getPack()), summaries: [] });
    fake.getPack.mockClear();
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members.map((m) => m.summary)).toEqual([
      { status: 'preparing' },
      { status: 'preparing' },
    ]);
    expect(fake.snapshot).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: cardOf read another assessment id than the member's -> this test failed
  it("an unavailable member's levels are those of the snapshot they joined with, read by its id, never a newer result", async () => {
    await loadPack(JOB, PACK);
    expect(fake.snapshot).toHaveBeenCalledWith(expect.anything(), SNAP_ARJUN);
  });

  it('once another rubric version is approved, an unavailable member reads no assessment (its competencies would have no names)', async () => {
    fake.approvedRubric.mockResolvedValue({ ...RUBRIC, id: id(15) });
    const page = await loadPack(JOB, PACK);
    expect(page !== 'notFound' && page?.members[1]?.summary).toEqual({
      status: 'unavailable',
      strengths: [],
      risks: [],
    });
    expect(fake.snapshot).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `pack?.jobId !== jobId` check from withPack -> this test failed (another job's pack was previewed)
  it("another job's pack, or none for a hiring owner not granted the job (getPack hides it): not found, no assessment read", async () => {
    fake.getPack.mockResolvedValue({ ...stored(OTHER_JOB), summaries: [] });
    expect(await loadPackPreview(JOB, PACK)).toBe('notFound');
    fake.getPack.mockResolvedValue(null);
    expect(await loadPackPreview(JOB, PACK)).toBe('notFound');
    expect(fake.snapshot).not.toHaveBeenCalled();
  });

  it('an interviewer gets the 403 page; a malformed id is not found', async () => {
    fake.getPack.mockRejectedValue(new ForbiddenError());
    await expect(loadPackPreview(JOB, PACK)).rejects.toThrow('403');
    expect(await loadPackPreview(JOB, 'not-a-uuid')).toBe('notFound');
  });
});

// AIV-P1-306: the results report never says "Preparing summary".
describe('resultsIn', () => {
  it('a member still being summarised reads as one with no summary, with the levels they joined with', async () => {
    fake.getPack.mockResolvedValue({ ...stored(), members: [{ ...joined('p1', 60, 80), assessmentId: 'a1' }] });
    fake.snapshot.mockResolvedValue({
      competencies: [
        { competencyId: LLM, weightPercent: 60, levelNeeded: 3, claimedLevel: 4, proven: { level: 4, itemIds: [] } },
        { competencyId: COST, weightPercent: 40, levelNeeded: 2, claimedLevel: 2, proven: { level: 0, itemIds: [] } },
      ],
    });
    const pack = await resultsIn(fake.ctx as WorkspaceContext, JOB, PACK);
    expect(pack).toMatchObject({
      members: [
        {
          summary: {
            status: 'unavailable',
            strengths: [{ name: 'LLM systems in production', proven: 4 }],
            risks: [{ name: 'Cost and reliability', proven: 0, claimed: 2 }],
          },
        },
      ],
    });
    expect(fake.snapshot).toHaveBeenCalledExactlyOnceWith(fake.ctx, 'a1');
    fake.getPack.mockResolvedValue(stored(OTHER_JOB));
    expect(await resultsIn(fake.ctx as WorkspaceContext, JOB, PACK)).toBe('notFound');
  });
});

const citing = (itemId: string | null, claim: boolean) => ({ itemId, label: 'Source', quote: 'ran it', claim });

// AIV-P1-306: summaries stored before it marked only a CV a claim, and stored text is never rewritten.
describe('a stored summary', () => {
  const [NOTE, REPO, CV] = [id(50), id(51), id(52)];
  const citations = [citing(NOTE, false), citing(REPO, false), citing(CV, true), citing(null, false)];
  const statement = { text: 'Ran it.', citations };

  // SAFETY: mutation check: gave the cards the summary as stored -> this test failed (the portal note unlabelled)
  it("labels what is only the candidate's word on the pack, in the client view and in the results", async () => {
    fake.getPack.mockResolvedValue({
      ...stored(),
      summaries: [
        {
          candidateId: 'p1',
          status: 'ready',
          summary: {
            strengths: [statement],
            risks: [statement],
            round1: statement,
            recommendation: { action: 'advance', focus: null, citations },
          },
        },
      ],
    });
    // The note is only their word; the CV stays a claim though its item reads as inspected.
    fake.inspected.mockResolvedValue(new Set([REPO, CV]));
    for (const read of [
      () => loadPack(JOB, PACK),
      () => loadPackPreview(JOB, PACK),
      () => resultsIn(fake.ctx as WorkspaceContext, JOB, PACK),
    ]) {
      const pack = await read();
      const card = pack && pack !== 'notFound' ? pack.members[0]?.summary : null;
      if (card?.status !== 'ready') throw new Error('A ready summary expected');
      const { strengths, risks, round1, recommendation } = card.summary;
      for (const s of [...strengths, ...risks, round1, recommendation])
        expect(s?.citations.map((c) => c.claim)).toEqual([true, false, true, false]);
    }
    expect(fake.inspected).toHaveBeenCalledWith(fake.ctx, [NOTE, REPO, CV]);
  });
});
