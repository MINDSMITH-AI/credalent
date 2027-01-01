import { CandidateError } from '@credalent/candidates';
import { IntakeError } from '@credalent/intake';
import { ForbiddenError } from '@credalent/workspaces';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inProgress } from '../domain/ranking.ts';
import { loadRanking } from './loadRanking.ts';

// AIV-P1-034: the ranked table's read, with the workspace context, intake, assessment and the scoring guide read faked.
// Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const applications = (...jobIds: string[]) =>
  jobIds.map((jobId) => ({ jobId, stage: 'new', sources: ['email'], files: [] }));
const VERSION = '0190d4a2-0000-7000-9000-000000000002';
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  hires: new Map<string, string>(),
  interviews: vi.fn(async (_ctx: unknown, _filter: string): Promise<unknown[]> => []),
  list: vi.fn(),
  ranking: vi.fn(),
  rubric: vi.fn(),
  detect: vi.fn(async (): Promise<unknown[]> => []),
  preview: vi.fn(),
  people: vi.fn(),
  jobs: vi.fn(),
  job: vi.fn(async (): Promise<{ title: string; stage?: string }> => ({ title: 'Senior AI Engineer' })),
  packs: vi.fn(async (): Promise<unknown[]> => []),
  statuses: vi.fn(async (_ctx: unknown, _jobId: string, _ids: string[]): Promise<unknown[]> => []),
  requests: vi.fn(async (_ctx: unknown, _jobId: string): Promise<unknown[]> => []),
  fileNames: vi.fn(async (_ctx: unknown, _ids: string[]) => new Map<string, string>()),
  user: vi.fn(async (id: string) => (id === 'u-ayesha' ? { displayName: 'Ayesha Perera' } : null)),
}));
// The month's evidence checks: not used up unless a test says so (server/features.test.ts has the rule).
const quota = vi.hoisted(() => ({ reached: vi.fn(async (..._args: unknown[]) => false) }));
// How long an arrival may wait for its read: no fixture here has, unless a test says so.
const waits = vi.hoisted(() => ({ minutes: 10_000_000 }));
vi.mock('@/server/env', () => ({ env: () => ({ CV_PARSE_STUCK_MINUTES: waits.minutes }) }));
vi.mock('@/server/features', () => ({ evidenceQuotaReached: quota.reached }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: fake.user }) }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
// AIV-P1-036: the `compare` flag is on here, so the role alone decides the bulk actions.
vi.mock('@/server/flags', () => ({ enabledFlags: () => new Set(['compare']) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRanking: fake.ranking }) }));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({ listPacks: fake.packs, listHiresForJobs: async () => fake.hires }),
}));
// AIV-P1-165: each applicant's CV state and file name; none unless a test sets them.
// AIV-P2-163: each open request's status chip; none unless a test sets them.
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listCvStatuses: fake.statuses, listOpenRequests: fake.requests }),
}));
vi.mock('@/server/files', () => ({ getFiles: () => ({ files: { fileNames: fake.fileNames } }) }));
// AIV-P2-007: each application's current round; none unless a test sets them.
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({ listInterviews: fake.interviews }) }));
vi.mock('@/server/jobs', () => ({
  getApprovedRubricReads: () => ({ approvedRubric: fake.rubric }),
  getJobs: () => ({ listJobs: fake.jobs, getJob: fake.job, listMustHaveTerms: async () => new Map() }),
}));
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ detectDuplicates: fake.detect, previewMerge: fake.preview, getPeople: fake.people }),
}));

const at = new Date('2026-11-14T08:00:00.000Z');
const sara = { applicationId: 'a1', personId: 'p1', displayName: 'Sara Al Qahtani', stage: 'new', receivedAt: at };
const ranked = {
  candidateId: 'p1',
  rank: 1,
  backedScore: 68,
  upperBound: 84,
  verifiedScore: null,
  skills: [],
  meetsNeed: 4,
  competencyCount: 6,
  confidence: 'High',
  missingCritical: ['c5'],
  gaps: ['c5'],
  assessedAt: at,
};
const rubric = (id: string) => ({ id, competencies: [{ id: 'c5', name: 'Product judgement' }] });

afterEach(() => vi.restoreAllMocks());

const unnamed = (n: number) => ({
  ...sara,
  applicationId: `a${n}`,
  personId: `p${n}`,
  displayName: 'Unnamed applicant',
});
const cv = (status: string, fileId: string | null = null) => ({ sourceId: `s-${status}`, fileId, status });

// AIV-P1-496: a CV read (p2), one still being read (p3) and a removed application (p4).
const arrangeAssess = () => {
  fake.list.mockResolvedValue([sara, unnamed(2), unnamed(3), { ...unnamed(4), stage: 'removed' }]);
  fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
  fake.rubric.mockResolvedValue(rubric(VERSION));
  fake.statuses.mockResolvedValue([
    { candidateId: 'p2', cv: cv('parsed'), mappingFailed: null },
    { candidateId: 'p3', cv: cv('pending', '0190d4a2-0000-7000-8000-0000000000f2'), mappingFailed: null },
    { candidateId: 'p4', cv: cv('parsed'), mappingFailed: null },
  ]);
};
/** The people a row offers to read or assess again. */
const offered = async () => {
  const data = await loadRanking(JOB);
  if (!data || data === 'notFound') throw new Error('no ranking');
  return data.rows.filter((row) => row.reassess || row.reread || row.cv?.retry).map((row) => row.personId);
};
const assessTargets = async () => {
  const data = await loadRanking(JOB);
  if (!data || data === 'notFound') throw new Error('no ranking');
  return data.rows.flatMap((row) => row.assess ?? []);
};

describe('loadRanking: each row says its own status while CVs are read (AIV-P1-165 §7)', () => {
  const FILE = '0190d4a2-0000-7000-8000-0000000000f1';
  // A file name can name the candidate: this one does, so a leak would show.
  const FILE_NAME = 'Maria-Santos-CV.pdf';
  const setUp = () => {
    fake.list.mockResolvedValue([sara, unnamed(2), unnamed(3), unnamed(4), unnamed(5), unnamed(6), unnamed(7)]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.statuses.mockResolvedValue([
      { candidateId: 'p1', cv: cv('parsed'), mappingFailed: null },
      { candidateId: 'p2', cv: cv('pending', FILE), mappingFailed: null },
      { candidateId: 'p3', cv: cv('unreadable'), mappingFailed: null },
      { candidateId: 'p4', cv: cv('failed'), mappingFailed: null },
      { candidateId: 'p5', cv: cv('waiting'), mappingFailed: null },
      { candidateId: 'p6', cv: cv('parsed'), mappingFailed: 'failed' },
      { candidateId: 'p7', cv: null, mappingFailed: null },
    ]);
    fake.fileNames.mockResolvedValue(new Map([[FILE, FILE_NAME]]));
  };
  afterEach(() => {
    ctx.role = 'recruiter';
    fake.statuses.mockResolvedValue([]);
    fake.fileNames.mockResolvedValue(new Map());
  });

  // AIV-P1-776: an older readable CV or a work link may still be there, so the one-person action stays.
  it('offers "Assess fully" on a held person whose newest CV gave nothing, and another CV when it was declined', async () => {
    setUp();
    fake.list.mockResolvedValue([sara, { ...unnamed(3), held: true }, { ...unnamed(2), held: true }]);
    fake.statuses.mockResolvedValue([
      { candidateId: 'p2', cv: cv('refused'), mappingFailed: null },
      { candidateId: 'p3', cv: cv('unreadable'), mappingFailed: null },
    ]);
    expect((await assessTargets()).map((t) => t.candidateId).toSorted()).toEqual(['p2', 'p3']);
    const data = await loadRanking(JOB);
    const refused = data && data !== 'notFound' ? data.rows.find((row) => row.personId === 'p2') : undefined;
    expect(refused?.cv).toMatchObject({ state: 'refused', anotherCv: `/app/jobs/${JOB}/message?selected=a2` });
  });

  // SAFETY: mutation check: kept `noEvidence` on the row -> this test failed
  it('AIV-P1-776: a result citing nothing on a CV that could not be read is not assessed yet', async () => {
    setUp();
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: [{ ...ranked, candidateId: 'p3', notYetScored: true }],
    });
    const data = await loadRanking(JOB);
    const row = data && data !== 'notFound' ? data.rows.find((r) => r.personId === 'p3') : undefined;
    expect(row).toMatchObject({ score: null, cv: { state: 'unreadable' } });
    expect(row?.noEvidence).toBeUndefined();
  });

  // AIV-P1-776: a corrupt replacement CV never costs a chosen person their row and its actions.
  // SAFETY: mutation check: dropped `chosen ||` -> these tests failed
  it.each(['interview', 'round2_shortlist', 'not_advanced'])(
    'keeps someone at %s in the ranked rows when their newest CV gave nothing',
    async (stage) => {
      setUp();
      fake.list.mockResolvedValue([sara, { ...unnamed(3), stage }]);
      fake.ranking.mockResolvedValue({
        status: 'ranked',
        rubricVersionId: VERSION,
        rows: [{ ...ranked, candidateId: 'p3', notYetScored: true }],
      });
      const data = await loadRanking(JOB);
      const row = data && data !== 'notFound' ? data.rows.find((r) => r.personId === 'p3') : undefined;
      expect(row).toMatchObject({ noEvidence: true, stage, cv: { state: 'unreadable' } });
    },
  );

  // SAFETY: mutation check: dropped `inPack.has(row.personId) ||` -> this test failed
  it('AIV-P1-776: keeps someone in a ready pack in the ranked rows when their newest CV gave nothing', async () => {
    setUp();
    fake.list.mockResolvedValue([sara, unnamed(3)]);
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: [{ ...ranked, candidateId: 'p3', notYetScored: true }],
    });
    fake.packs.mockResolvedValueOnce([{ id: 'k1', name: 'Round 2', status: 'ready', candidateIds: ['p3'] }]);
    const data = await loadRanking(JOB);
    const row = data && data !== 'notFound' ? data.rows.find((r) => r.personId === 'p3') : undefined;
    expect(row).toMatchObject({ inPack: true, noEvidence: true, cv: { state: 'unreadable' } });
  });

  it('reading, unreadable, failed, waiting, could not assess and no CV; "Try again" only where it can help', async () => {
    setUp();
    const data = await loadRanking(JOB);
    if (!data || data === 'notFound') throw new Error('no ranking');
    const byId = new Map(data.rows.map((row) => [row.personId, row]));
    // Scored: the score speaks, no CV state.
    expect(byId.get('p1')?.cv).toBeUndefined();
    expect(byId.get('p2')).toMatchObject({ cv: { state: 'reading', retry: null }, fileName: FILE_NAME });
    // AIV-P1-468: a CV with no text to read is re-assessed by a person, never left with nothing to do.
    expect(byId.get('p3')?.cv).toEqual({
      state: 'unreadable',
      retry: { kind: 'reassess', candidateId: 'p3', jobId: JOB },
      // AIV-P1-776: and the message asking for another CV, as the profile offers it.
      anotherCv: `/app/jobs/${JOB}/message?selected=a3`,
    });
    expect(byId.get('p4')?.cv).toEqual({ state: 'failed', retry: { kind: 'cv', sourceId: 's-failed', jobId: JOB } });
    expect(byId.get('p5')?.cv).toEqual({ state: 'waiting', retry: null });
    expect(byId.get('p6')?.cv).toEqual({
      state: 'couldNotAssess',
      retry: { kind: 'mapping', candidateId: 'p6', jobId: JOB },
    });
    expect(byId.get('p7')?.cv).toEqual({ state: 'noCv', retry: null });
    expect(data.rows.filter((row) => row.addCv).map((row) => row.personId)).toEqual(['p7']);
    expect(fake.statuses).toHaveBeenCalledWith(ctx, JOB, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    // Only the unnamed applicant's CV file is named.
    expect(fake.fileNames).toHaveBeenCalledWith(ctx, [FILE]);
  });

  // SAFETY: mutation check: logged the rows' file names under the allowlisted `credalent.intake.applications` key ->
  // this test failed (the line contained "Maria-Santos-CV")
  it('the file name reaches the page only: never the log line, nor any link the row builds', async () => {
    setUp();
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows.find((r) => r.personId === 'p2')?.fileName).toBe(FILE_NAME);
    const logged = write.mock.calls.map(([chunk]) => String(chunk)).join('');
    expect(logged).toContain('ranking listed');
    expect(logged).not.toMatch(/Maria|Santos|\.pdf/);
  });

  // SAFETY: mutation check: set `mayReassess` to true for every role -> this test failed (a hiring owner got "Re-assess")
  // SAFETY: mutation check: set `canExport` for every role -> this test failed (a hiring owner was offered "Export CSV")
  // SAFETY: mutation check: set `canRemove` for every role -> this test failed (a hiring owner was offered "Remove from job")
  it.each(['hiring_owner', 'interviewer'])(
    'a %s sees each status, with no "Try again", no "Re-assess" and no file name',
    async (role) => {
      setUp();
      ctx.role = role;
      const data = await loadRanking(JOB);
      if (!data || data === 'notFound') throw new Error('no ranking');
      expect(data.rows.every((row) => !row.cv?.retry && !row.reassess && !row.fileName)).toBe(true);
      expect(data.canExport).toBeUndefined();
      // AIV-P2-153: nor "Add from your candidates".
      expect(data.canAddFromCandidates).toBeUndefined();
      expect(data.canRemove).toBeUndefined();
      expect(data.rows.find((r) => r.personId === 'p4')?.cv?.state).toBe('failed');
      expect(fake.fileNames).not.toHaveBeenCalled();
    },
  );

  // AIV-P2-219: her duplicates are read (the candidates module compares only the people she reaches), and so are file
  // names and CV mentions, which the files and evidence modules narrow to the jobs she sees.
  // SAFETY: mutation check: removed the `ask_admin` catch in duplicatesOf -> this test failed (CandidateError thrown)
  it("a recruiter in a group gets her job's rows with their file names, and a duplicate that is an admin's to merge says so with no job named", async () => {
    setUp();
    // Sara may be Tarek Mansour, whose record is also on a job she does not see, and Sami Haddad, who is on hers only.
    fake.detect.mockResolvedValue([
      {
        personId: 'p1',
        merged: [],
        possible: [
          { personId: 'p-tarek', displayName: 'Tarek Mansour', reasons: ['same_email'] },
          { personId: 'p-sami', displayName: 'Sami Haddad', reasons: ['same_name'] },
        ],
      },
    ]);
    const side = (displayName: string) => ({
      displayName,
      emails: [],
      phones: [],
      evidenceSources: 0,
      applications: [{ jobId: JOB, stage: 'new', sources: ['email'], files: [{ fileId: FILE, receivedAt: at }] }],
    });
    fake.preview.mockImplementation(async (_ctx: unknown, survivorId: string) => {
      if (survivorId === 'p-tarek') throw new CandidateError('ask_admin');
      return { survivor: side('Sami Haddad'), merged: side('Sara Al Qahtani') };
    });
    fake.jobs.mockResolvedValue([{ id: JOB, title: 'Senior AI Engineer' }]);
    const grouped = ctx as { reach?: object };
    grouped.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    try {
      const data = await loadRanking(JOB);
      if (!data || data === 'notFound') throw new Error('no ranking');
      expect(data.rows).toHaveLength(7);
      expect(data.rows.find((row) => row.personId === 'p2')?.fileName).toBe(FILE_NAME);
      const [tarek, sami] = data.rows.find((row) => row.personId === 'p1')?.duplicates?.possible ?? [];
      expect(tarek).toEqual({ personId: 'p-tarek', name: 'Tarek Mansour', reasons: ['same_email'], askAdmin: true });
      expect(sami).toMatchObject({ personId: 'p-sami', from: null, survivor: { name: 'Sami Haddad' } });
      expect(JSON.stringify(data)).not.toContain('cannot see');
    } finally {
      delete grouped.reach;
      fake.detect.mockImplementation(async () => []);
    }
  });

  it('a recruiter gets "Re-assess" on the scored row only, for that candidate and job (AIV-P1-201)', async () => {
    setUp();
    const data = await loadRanking(JOB);
    if (!data || data === 'notFound') throw new Error('no ranking');
    expect(data.rows.filter((row) => row.reassess).map((row) => row.reassess)).toEqual([
      { kind: 'reassess', candidateId: 'p1', jobId: JOB },
    ]);
  });

  // SAFETY: mutation check: dropped `open` from the reassess, reread and cvsOf conditions -> this test failed
  it('Scenario: A closed job offers no "Re-assess", "Re-read CV and links" or "Try again" (AIV-P1-725)', async () => {
    setUp();
    expect(await offered()).toEqual(expect.arrayContaining(['p1', 'p3', 'p4', 'p6']));
    fake.job.mockResolvedValueOnce({ title: 'Senior AI Engineer', stage: 'closed' });
    expect(await offered()).toEqual([]);
  });

  // AIV-P1-496: "Run first pass" is the CV read and not assessed yet, on an open job, for who may act.
  describe('Run first pass', () => {
    it('is offered for a CV read with no first pass: not for a scored row, a CV still being read or a removed one', async () => {
      arrangeAssess();
      expect(await assessTargets()).toEqual([{ candidateId: 'p2', jobId: JOB }]);
    });

    // SAFETY: mutation check: dropped `open &&` from the firstPass condition -> this test failed (a closed job offered it)
    it('is not offered on a closed job', async () => {
      arrangeAssess();
      fake.job.mockResolvedValueOnce({ title: 'Senior AI Engineer', stage: 'closed' });
      expect(await assessTargets()).toEqual([]);
    });

    // SAFETY: mutation check: dropped `mayReassess &&` from the firstPass condition -> this test failed
    it.each(['hiring_owner', 'interviewer'])('is not offered to a %s', async (role) => {
      arrangeAssess();
      ctx.role = role;
      expect(await assessTargets()).toEqual([]);
    });
  });

  it('at the month’s quota a CV waiting to be assessed reads "Not inspected yet"; scores and order stand', async () => {
    arrangeAssess();
    const before = await loadRanking(JOB);
    quota.reached.mockResolvedValueOnce(true);
    const after = await loadRanking(JOB);
    if (before === 'notFound' || after === 'notFound' || !before || !after) throw new Error('no ranking');
    const states = (data: typeof before) => data.rows.map((r) => r.cv?.state);
    expect(states(before)).toContain('assessing');
    expect(states(after)).not.toContain('assessing');
    expect(states(after)).toContain('notInspected');
    expect(after.rows.map((r) => [r.personId, r.score])).toEqual(before.rows.map((r) => [r.personId, r.score]));
  });

  it('before the scoring guide is approved a read CV waits for approval, and nothing is "assessing"', async () => {
    setUp();
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows.find((r) => r.personId === 'p1')?.cv?.state).toBe('afterApproval');
  });
});

describe('loadRanking', () => {
  // SAFETY: mutation check: logged the applicants under the allowlisted `credalent.assessment.ranked` key -> this test failed (the line contained "Sara")
  it('joins the ranking to the applicants by person id, and logs ids and counts, never a name or score', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    const data = await loadRanking(JOB);
    expect(data).toMatchObject({ jobId: JOB, awaitingRubric: false, rows: [{ id: 'a1', score: { rank: 1 } }] });
    expect(data !== 'notFound' && data?.rows[0]?.score?.missing).toEqual(['Product judgement']);
    expect(fake.ranking).toHaveBeenCalledWith(ctx, JOB);
    const lines = write.mock.calls.map(([chunk]) => String(chunk));
    expect(lines.join('')).not.toMatch(/Sara|Product judgement/);
    const logged = lines
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l['msg'] === 'ranking listed');
    expect(logged).toMatchObject({
      jobId: JOB,
      'credalent.intake.applications': 1,
      'credalent.assessment.ranked': 1,
    });
  });

  it('names nothing from a scoring guide version other than the ranking’s', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric('0190d4a2-0000-7000-9000-000000000003'));
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows[0]?.score?.missing).toEqual([]);
  });

  it('a job awaiting its scoring guide lists every applicant unscored, without reading the scoring guide', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    fake.rubric.mockClear();
    expect(await loadRanking(JOB)).toEqual({
      jobId: JOB,
      awaitingRubric: true,
      rows: [{ id: 'a1', personId: 'p1', name: 'Sara Al Qahtani', stage: 'new', score: null }],
      bulkActions: ['compare', 'chooseForInterview', 'addToPack', 'requestEvidence', 'message'],
      canExport: true,
      canRemove: true,
      canAddFromCandidates: true,
      packs: [],
      jobTitle: 'Senior AI Engineer',
    });
    expect(fake.rubric).not.toHaveBeenCalled();
  });

  it('a removed application carries who removed it, by display name, when and why (AIV-P1-465)', async () => {
    const removedAt = new Date('2026-12-11T09:00:00.000Z');
    fake.list.mockResolvedValue([
      {
        applicationId: 'a1',
        personId: 'p1',
        displayName: 'Arjun Menon',
        stage: 'removed',
        receivedAt: removedAt,
        source: 'email',
        cvReceived: false,
        removal: { by: 'u-ayesha', at: removedAt, reason: 'wrong_cv', note: null },
      },
    ]);
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    const data = await loadRanking(JOB);
    if (!data || data === 'notFound') throw new Error('no ranking');
    expect(data.rows[0]?.removal).toEqual({ at: removedAt, by: 'Ayesha Perera', reason: 'wrong_cv', note: null });
    expect(fake.user).toHaveBeenCalledWith('u-ayesha', ctx);
  });

  // SAFETY: mutation check: dropped ForbiddenError from the catch -> this test failed (rejected instead of 'notFound')
  it("a job the member cannot see (intake's or assessment's refusal), or a malformed id, is not found", async () => {
    fake.list.mockRejectedValueOnce(new IntakeError('job_not_found'));
    expect(await loadRanking(JOB)).toBe('notFound');
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockRejectedValueOnce(new ForbiddenError());
    expect(await loadRanking(JOB)).toBe('notFound');
    fake.list.mockClear();
    expect(await loadRanking('not-a-uuid')).toBe('notFound');
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('a recruiter gets each row’s duplicates: the merged count, and every possible duplicate with what a merge combines, emails, phones and files included (AIV-P1-018, AIV-P1-474, AIV-P1-475)', async () => {
    const CV_P0 = '0190d4a2-0000-7000-9000-0000000000f0';
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    fake.detect.mockResolvedValueOnce([
      {
        personId: 'p1',
        possible: [
          { personId: 'p2', displayName: 'Sara Q.', reasons: ['same_email'] },
          { personId: 'p0', displayName: 'Sara Al-Qahtani', reasons: ['same_name'] },
        ],
        merged: [{ mergeId: 'm1', displayName: 'Sara Al Qahtani', mergedAt: at, automatic: true, undoable: true }],
      },
    ]);
    const side = (
      personId: string,
      displayName: string,
      stage: string,
      files: { fileId: string; receivedAt: Date }[],
    ) => ({
      personId,
      displayName,
      emails: [`${personId}@example.com`],
      phones: [],
      applications: [{ jobId: JOB, stage, sources: ['linkedin'], files }],
      evidenceSources: 1,
    });
    fake.preview.mockImplementation(async (_ctx: unknown, survivorId: string) => ({
      survivor: side(survivorId, survivorId === 'p0' ? 'Sara Al-Qahtani' : 'Sara Q.', 'in_process', [
        { fileId: CV_P0, receivedAt: at },
      ]),
      merged: side('p1', 'Sara Al Qahtani', 'new', []),
    }));
    fake.fileNames.mockResolvedValue(new Map([[CV_P0, 'sara-al-qahtani.pdf']]));
    fake.jobs.mockResolvedValueOnce([{ id: JOB, title: 'Senior AI Engineer' }]);
    const data = await loadRanking(JOB);
    expect(fake.detect).toHaveBeenCalledWith(ctx, ['p1']);
    expect(fake.preview.mock.calls.map(([, survivor, merged]) => [survivor, merged])).toEqual([
      ['p2', 'p1'],
      ['p0', 'p1'],
    ]);
    const survivor = (personId: string, name: string) => ({
      name,
      emails: [`${personId}@example.com`],
      phones: [],
      files: [{ fileId: CV_P0, name: 'sara-al-qahtani.pdf', receivedAt: at }],
      applications: [{ job: 'Senior AI Engineer', stage: 'in_process', sources: ['linkedin'], keepsStage: null }],
      evidenceSources: 1,
      score: null,
    });
    // Both applied to the job: the merged side says the survivor's stage remains.
    const merged = {
      name: 'Sara Al Qahtani',
      emails: ['p1@example.com'],
      phones: [],
      files: [],
      applications: [{ job: 'Senior AI Engineer', stage: 'new', sources: ['linkedin'], keepsStage: 'in_process' }],
      evidenceSources: 1,
      score: null,
    };
    expect(data !== 'notFound' && data?.rows[0]?.duplicates).toEqual({
      personId: 'p1',
      mergedCount: 1,
      // Undo is for admins; this viewer is a recruiter.
      undo: null,
      // The contact match first, as detection orders them; the earlier records are on this job only: no "from".
      possible: [
        {
          personId: 'p2',
          name: 'Sara Q.',
          reasons: ['same_email'],
          from: null,
          survivor: survivor('p2', 'Sara Q.'),
          merged,
        },
        {
          personId: 'p0',
          name: 'Sara Al-Qahtani',
          reasons: ['same_name'],
          from: null,
          survivor: survivor('p0', 'Sara Al-Qahtani'),
          merged,
        },
      ],
    });
  });

  it('the possible duplicate names another job the earlier record applied to, never this one (AIV-P1-284)', async () => {
    const QA = '0190d4a2-0000-7000-9000-000000002840';
    const HIDDEN = '0190d4a2-0000-7000-9000-000000002841';
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    fake.detect.mockResolvedValueOnce([
      {
        personId: 'p1',
        possible: [{ personId: 'p0', displayName: 'Sara Al-Qahtani', reasons: ['same_name'] }],
        merged: [],
      },
    ]);
    fake.preview.mockResolvedValueOnce({
      // This job first, then one this member cannot see, then QA Automation Engineer.
      survivor: {
        personId: 'p0',
        displayName: 'Sara Al-Qahtani',
        emails: [],
        phones: [],
        applications: applications(JOB, HIDDEN, QA),
        evidenceSources: 0,
      },
      merged: {
        personId: 'p1',
        displayName: 'Sara Al Qahtani',
        emails: [],
        phones: [],
        applications: applications(JOB),
        evidenceSources: 0,
      },
    });
    fake.jobs.mockResolvedValueOnce([
      { id: JOB, title: 'Senior AI Engineer' },
      { id: QA, title: 'QA Automation Engineer' },
    ]);
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows[0]?.duplicates?.possible[0]).toMatchObject({
      from: 'QA Automation Engineer',
    });
  });

  // SAFETY: mutation check: removed the role check from duplicatesOf -> this test failed (detectDuplicates called)
  // SAFETY: mutation check: passed 'recruiter' instead of ctx.role to bulkActionsFor -> this test failed (bulkActions was ['compare'])
  it('a hiring owner or interviewer is never sent duplicates, nor offered a bulk action (AIV-P1-036)', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'awaiting_rubric' });
    fake.detect.mockClear();
    ctx.role = 'interviewer';
    try {
      const data = await loadRanking(JOB);
      expect(data !== 'notFound' && data?.rows[0]?.duplicates).toBeUndefined();
      expect(data !== 'notFound' && data?.bulkActions).toEqual([]);
      expect(fake.detect).not.toHaveBeenCalled();
    } finally {
      ctx.role = 'recruiter';
    }
  });

  it('offers the undecided packs and marks their members "In shortlist pack" (AIV-P2-010)', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.packs.mockResolvedValueOnce([
      { id: 'k1', name: 'Round 2 shortlist', status: 'ready', candidateIds: ['p1'] },
      { id: 'k0', name: 'Round 1 shortlist', status: 'decided', candidateIds: ['p9'] },
    ]);
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.packs).toEqual([{ id: 'k1', name: 'Round 2 shortlist', candidateIds: ['p1'] }]);
    expect(data !== 'notFound' && data?.rows[0]?.inPack).toBe(true);
    expect(fake.packs).toHaveBeenCalledWith(ctx, JOB);
  });

  it('gives each row its open request status chip, only for members who request evidence (AIV-P2-163)', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.requests.mockResolvedValue([{ candidateId: 'p1', state: 'expired' }]);
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows[0]?.request).toBe('expired');
    expect(fake.requests).toHaveBeenCalledWith(ctx, JOB);
    // On a closed job (no bulk actions) a recruiter still sees the chip: it acts on nothing.
    fake.job.mockResolvedValueOnce({ title: 'Senior AI Engineer', stage: 'closed' });
    const closed = await loadRanking(JOB);
    expect(closed !== 'notFound' && closed?.bulkActions).toEqual([]);
    expect(closed !== 'notFound' && closed?.rows[0]?.request).toBe('expired');
    // A hiring owner reads no requests (`evidence_request.view` is admins' and recruiters'): no chip, no read.
    fake.requests.mockClear();
    ctx.role = 'hiring_owner';
    const owner = await loadRanking(JOB);
    expect(owner !== 'notFound' && owner?.rows[0]?.request).toBeUndefined();
    expect(fake.requests).not.toHaveBeenCalled();
  });

  it("gives each row its application's current interview round, read from the member's interviews (AIV-P2-007)", async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    const round1 = {
      id: 'i1',
      applicationId: 'a1',
      round: 1,
      roundName: null,
      roundFormat: null,
      status: 'scheduled',
      scheduledAt: new Date('2099-11-20T10:00:00.000Z'),
      createdAt: at,
    };
    fake.interviews.mockImplementation(async (_ctx, filter) => (filter === 'ongoing' ? [round1] : []));
    const data = await loadRanking(JOB);
    expect(data !== 'notFound' && data?.rows[0]?.interview).toEqual({
      id: 'i1',
      round: 1,
      roundName: null,
      status: 'scheduled',
      scheduledAt: '2099-11-20T10:00:00.000Z',
      today: false,
    });
    expect(fake.interviews.mock.calls.map(([, filter]) => filter)).toEqual(['ongoing', 'completed']);
    fake.interviews.mockReset();
    fake.interviews.mockResolvedValue([]);
  });

  // SAFETY: mutation check: read the packs for every role -> this test failed (listPacks called for an interviewer)
  it('a member with no pack action never reads the packs', async () => {
    fake.list.mockResolvedValue([sara]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [ranked] });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.packs.mockClear();
    ctx.role = 'hiring_owner';
    try {
      const data = await loadRanking(JOB);
      expect(data !== 'notFound' && data?.packs).toBeUndefined();
      expect(fake.packs).not.toHaveBeenCalled();
    } finally {
      ctx.role = 'recruiter';
    }
  });

  it('any other failure reaches the error state', async () => {
    fake.list.mockRejectedValue(new Error('connection lost'));
    await expect(loadRanking(JOB)).rejects.toThrow('connection lost');
  });
});

// AIV-P1-468: a row assessed with nothing cited says why when its CV gave nothing, and offers Re-assess beside the
// row's "Request evidence"; one whose CV is still on its way says nothing more.
describe('Scenario: A CV that was read but gave nothing says so (AIV-P1-468)', () => {
  // SAFETY: mutation check: kept hiding the CV state of every no-evidence row (`row.score || row.noEvidence`) -> failed
  it('his row reads "We read this CV but found nothing…" with Re-assess; one still assessing shows no CV state', async () => {
    fake.list.mockResolvedValue([sara, unnamed(8), unnamed(9)]);
    const nothing = (candidateId: string, rank: number) => ({ ...ranked, candidateId, rank, notYetScored: true });
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: [ranked, nothing('p8', 2), nothing('p9', 3)],
    });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.statuses.mockResolvedValue([
      { candidateId: 'p1', cv: cv('parsed'), mappingFailed: null, nothingFound: false },
      { candidateId: 'p8', cv: cv('parsed'), mappingFailed: null, nothingFound: true },
      { candidateId: 'p9', cv: cv('parsed'), mappingFailed: null, nothingFound: false },
    ]);
    const data = await loadRanking(JOB);
    if (!data || data === 'notFound') throw new Error('no ranking');
    const byId = new Map(data.rows.map((row) => [row.personId, row]));
    expect(byId.get('p8')).toMatchObject({
      noEvidence: true,
      cv: { state: 'nothingFound', retry: { kind: 'reassess', candidateId: 'p8', jobId: JOB } },
    });
    expect(byId.get('p9')?.noEvidence).toBe(true);
    expect(byId.get('p9')?.cv).toBeUndefined();
  });
});

const side = (personId: string) => ({
  personId,
  displayName: 'Sara Al Qahtani',
  emails: [],
  phones: [],
  applications: [],
  evidenceSources: 1,
});

const load = async () => {
  const data = await loadRanking(JOB);
  if (!data || data === 'notFound') throw new Error('no ranking');
  return new Map(data.rows.map((row) => [row.personId, row]));
};

describe('loadRanking: AIV-P1-782', () => {
  const second = { ...sara, applicationId: 'a2', personId: 'p2', held: true };
  const setUp = (rows: unknown[] = [ranked]) => {
    fake.list.mockResolvedValue([sara, second]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows });
    fake.rubric.mockResolvedValue(rubric(VERSION));
    fake.people.mockResolvedValue(
      new Map([
        ['p1', { emails: ['sara.alqahtani@example.com'] }],
        ['p2', { emails: ['sara.q@example.com'] }],
      ]),
    );
    fake.statuses.mockResolvedValue([
      { candidateId: 'p1', cv: cv('parsed'), mappingFailed: null },
      { candidateId: 'p2', cv: null, mappingFailed: null },
    ]);
  };
  afterEach(() => {
    ctx.role = 'recruiter';
    fake.statuses.mockResolvedValue([]);
  });

  // SAFETY: mutation check: dropped `state !== 'noCv'` from `assess` -> this test failed ("Assess fully" was offered)
  it('someone held with no CV is offered "Add CV", never "Assess fully"', async () => {
    setUp();
    const row = (await load()).get('p2');
    expect(row).toMatchObject({ addCv: true, cv: { state: 'noCv' } });
    expect(row).not.toHaveProperty('assess');
  });

  // SAFETY: mutation check: left `arrivalStuck` out of cvsOf -> this test failed ("received": the page kept refreshing)
  it('a CV that arrived long ago and was never read says so, and is not being assessed', async () => {
    setUp();
    fake.list.mockResolvedValue([sara, { ...second, held: undefined, cvReceived: true }]);
    waits.minutes = 10;
    const row = (await load()).get('p2');
    waits.minutes = 10_000_000;
    expect(row?.cv?.state).toBe('stuck');
    expect(row && inProgress([row])).toBe(0);
  });

  it('a result citing nothing, with no CV, is not an assessment', async () => {
    setUp([ranked, { ...ranked, candidateId: 'p2', rank: 2, backedScore: 0, upperBound: 0, notYetScored: true }]);
    expect((await load()).get('p2')).not.toHaveProperty('noEvidence');
  });

  it('two people of one name carry their addresses for a recruiter', async () => {
    setUp();
    const rows = await load();
    expect([rows.get('p1')?.apart, rows.get('p2')?.apart]).toEqual([
      { email: 'sara.alqahtani@example.com' },
      { email: 'sara.q@example.com' },
    ]);
  });

  // SAFETY: mutation check: dropped the role check in apartOf -> this test failed (the addresses were read and shown)
  it('a hiring owner is told when each was added, and no address is read (AGENTS.md 1.9)', async () => {
    setUp();
    ctx.role = 'hiring_owner';
    fake.people.mockClear();
    const rows = await load();
    expect([rows.get('p1')?.apart, rows.get('p2')?.apart]).toEqual([{ addedAt: at }, { addedAt: at }]);
    expect(fake.people).not.toHaveBeenCalled();
  });

  it('a merge preview has each side’s score on this job', async () => {
    setUp();
    fake.detect.mockResolvedValueOnce([
      {
        personId: 'p2',
        possible: [{ personId: 'p1', displayName: 'Sara Al Qahtani', reasons: ['same_name'] }],
        merged: [],
      },
    ]);
    fake.preview.mockResolvedValueOnce({ survivor: side('p1'), merged: side('p2') });
    fake.jobs.mockResolvedValueOnce([]);
    expect((await load()).get('p2')?.duplicates?.possible[0]).toMatchObject({
      survivor: { score: { backed: 68, upTo: 84 } },
      merged: { score: null },
    });
  });
});
