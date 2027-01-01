import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPeople } from './loadPeople.ts';

// AIV-P1-048: the all-candidates read, with the workspace context, jobs, intake, assessment and decisions faked.
// Synthetic cast and ids only.
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  statuses: vi.fn(async (..._args: unknown[]): Promise<Map<string, unknown[]>> => new Map()),
  requests: new Map<string, { candidateId: string; state: string }[]>(),
  interviews: vi.fn(async (_ctx: unknown, _filter: string): Promise<unknown[]> => []),
  workspace: vi.fn(),
  jobs: vi.fn(),
  list: vi.fn(),
  ranking: vi.fn(),
  packs: vi.fn(async (_ctx: unknown, _jobId: string): Promise<unknown[]> => []),
}));
/** A batched read (AIV-P1-574) answered job by job, so each test still says what one job returns. */
const forJobs = vi.hoisted(
  () => async (read: (ctx: unknown, jobId: string) => unknown, c: unknown, ids: readonly string[]) =>
    new Map(await Promise.all(ids.map(async (id) => [id, await read(c, id)] as const))),
);
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: fake.workspace,
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listOpenRequestsForJobs: async () => fake.requests, listCvStatusesForJobs: fake.statuses }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }) }));
// AIV-P1-527: Sara has three live applications and a removed one, in any job.
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJobs: (c: unknown, ids: string[]) => forJobs(fake.list, c, ids),
    listApplicationsOfPeople: async () =>
      ['assessing', 'new', 'interview', 'removed'].map((stage) => ({ personId: 'p-sara', stage })),
  }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    listApplicantRankings: async (c: unknown, ids: string[]) => Object.fromEntries(await forJobs(fake.ranking, c, ids)),
  }),
}));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    listPacksForJobs: (c: unknown, ids: string[]) => forJobs(fake.packs, c, ids),
    listHiresForJobs: async () => new Map(),
  }),
}));
// AIV-P2-007: each application's current round; none unless a test sets them.
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({ listInterviews: fake.interviews }) }));

const at = new Date('2026-11-14T08:00:00.000Z');
const applicant = (jobId: string) => ({
  applicationId: `a-${jobId}`,
  personId: 'p-sara',
  displayName: 'Sara Al Qahtani',
  stage: 'new',
  receivedAt: at,
});
const ranked = (backedScore: number) => ({
  candidateId: 'p-sara',
  rank: 1,
  backedScore,
  upperBound: backedScore + 16,
  verifiedScore: null,
  skills: [],
  meetsNeed: 4,
  competencyCount: 6,
  confidence: 'High',
  missingCritical: [],
  gaps: [],
  assessedAt: at,
});

afterEach(() => vi.clearAllMocks());

describe('loadPeople', () => {
  it('reads every open, ranked job in the active workspace and lists a person in two jobs once', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([
      { id: 'j-ai', title: 'Senior AI Engineer', stage: 'round_1' },
      { id: 'j-be', title: 'Staff Backend Engineer', stage: 'collecting_evidence' },
      { id: 'j-old', title: 'Data Engineer', stage: 'closed' },
      { id: 'j-draft', title: 'Senior Product Designer', stage: 'defining_rubric' },
    ]);
    fake.ranking.mockImplementation(async (_ctx: unknown, jobId: string) =>
      jobId === 'j-draft'
        ? { status: 'awaiting_rubric' }
        : { status: 'ranked', rubricVersionId: 'v1', rows: [ranked(jobId === 'j-ai' ? 68 : 46)] },
    );
    fake.list.mockImplementation(async (_ctx: unknown, jobId: string) => [applicant(jobId)]);
    fake.packs.mockImplementation(async (_ctx: unknown, jobId: string) =>
      jobId === 'j-ai' ? [{ id: 'k1', name: 'Round 2', status: 'ready', candidateIds: ['p-sara'] }] : [],
    );

    const data = await loadPeople();

    // A closed job is not read at all; a job on a draft scoring guide is asked only for its (empty) ranking.
    expect(fake.ranking.mock.calls.map(([, jobId]) => jobId)).toEqual(['j-ai', 'j-be', 'j-draft']);
    expect(fake.list.mock.calls.map(([, jobId]) => jobId)).toEqual(['j-ai', 'j-be']);
    expect(data?.people).toHaveLength(1);
    expect(data?.people[0]?.job).toMatchObject({ jobTitle: 'Senior AI Engineer', row: { inPack: true } });
    expect(data?.people[0]?.others.map((j) => j.jobTitle)).toEqual(['Staff Backend Engineer']);
    // AIV-P1-527: "In N jobs" counts live applications in every job, not only the assessed ones listed.
    expect(data?.people[0]?.liveJobs).toBe(3);
  });

  // AIV-P1-782: the same rule as the ranking; a person chosen stays, uncounted.
  it('leaves out an empty result on no CV, keeps it for someone chosen, and reads the CVs once for every job', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([
      { id: 'j-ai', title: 'Senior AI Engineer', stage: 'round_1' },
      { id: 'j-be', title: 'Staff Backend Engineer', stage: 'round_1' },
    ]);
    const empty = { ...ranked(0), upperBound: 0, notYetScored: true };
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [empty] });
    fake.list.mockImplementation(async (_ctx: unknown, jobId: string) => [
      { ...applicant(jobId), stage: jobId === 'j-ai' ? 'interview' : 'new' },
    ]);
    fake.packs.mockResolvedValue([]);
    const none = [{ candidateId: 'p-sara', cv: null, mappingFailed: null }];
    fake.statuses.mockResolvedValue(
      new Map([
        ['j-ai', none],
        ['j-be', none],
      ]),
    );
    const data = await loadPeople();
    expect(data?.jobs.map((job) => job.id)).toEqual(['j-ai']);
    expect(data?.people[0]?.job.row).toMatchObject({ noEvidence: true, uncounted: true });
    expect(fake.statuses).toHaveBeenCalledTimes(1);
  });

  // AIV-P1-783 (F96): the row carries what `nextAction` reads, so it says what the profile says.
  it('says who answered a request, on the job it was for only', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([
      { id: 'j-ai', title: 'Senior AI Engineer', stage: 'round_1' },
      { id: 'j-be', title: 'Staff Backend Engineer', stage: 'round_1' },
    ]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(46)] });
    fake.list.mockImplementation(async (_ctx: unknown, jobId: string) => [applicant(jobId)]);
    fake.packs.mockResolvedValue([]);
    fake.requests.set('j-ai', [{ candidateId: 'p-sara', state: 'answered' }]);
    const [sara] = (await loadPeople())?.people ?? [];
    fake.requests.clear();
    const all = sara ? [sara.job, ...sara.others] : [];
    expect(all.map((j) => [j.jobId, j.row.request]).toSorted()).toEqual([
      ['j-ai', 'answered'],
      ['j-be', undefined],
    ]);
  });

  // SAFETY: mutation check: dropped .filter(inLiveView) in loadPeople -> this test failed (Sara listed)
  it('leaves out an archived person (AIV-P2-140)', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-ai', title: 'Senior AI Engineer', stage: 'round_1' }]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(68)] });
    fake.list.mockResolvedValue([{ ...applicant('j-ai'), archivedAt: at }]);
    fake.packs.mockResolvedValue([]);
    expect((await loadPeople())?.people).toEqual([]);
    // Packed since: in a live process again, so shown.
    fake.packs.mockResolvedValue([{ id: 'k1', name: 'Round 2', status: 'ready', candidateIds: ['p-sara'] }]);
    expect((await loadPeople())?.people).toHaveLength(1);
  });

  it('is null with no active workspace', async () => {
    fake.workspace.mockResolvedValue(null);
    expect(await loadPeople()).toBeNull();
    expect(fake.jobs).not.toHaveBeenCalled();
  });
});
