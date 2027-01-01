import { afterEach, describe, expect, it, vi } from 'vitest';
import { countNewApplications, loadInbox } from './loadInbox.ts';

// AIV-P1-021: the Inbox read, with the workspace context, jobs, intake and assessment faked. Synthetic cast and ids only.
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  workspace: vi.fn(),
  jobs: vi.fn(),
  list: vi.fn(),
  firstPasses: vi.fn(),
  cvs: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  requests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  terms: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  mentions: vi.fn(async (..._args: unknown[]) => new Map<string, unknown>()),
  rubric: vi.fn(async (..._args: unknown[]) => ({ competencies: [{ id: 'c1', name: 'Test automation design' }] })),
}));
/** A batched read (AIV-P1-574) answered job by job, so each test still says what one job returns. */
const forJobs = vi.hoisted(
  () => async (read: (ctx: unknown, jobId: string) => unknown, c: unknown, ids: readonly string[]) =>
    new Map(await Promise.all(ids.map(async (id) => [id, await read(c, id)] as const))),
);
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listHiresForJobs: async () => new Map() }) }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace: fake.workspace }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    listJobs: fake.jobs,
    listApprovedRubrics: (c: unknown, ids: string[]) => forJobs(fake.rubric, c, ids),
    listMustHaveTerms: (c: unknown, ids: string[]) => forJobs(fake.terms, c, ids),
  }),
}));
// AIV-P1-527: Fatima has three live applications and a removed one, in any job.
const ofPeople = vi.hoisted(() =>
  vi.fn(async (..._args: unknown[]) =>
    ['assessing', 'new', 'interview', 'removed'].map((stage) => ({ personId: 'p-fatima', stage })),
  ),
);
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listNewApplicationsForJobs: (c: unknown, ids: string[]) => forJobs(fake.list, c, ids),
    listApplicationsOfPeople: ofPeople,
  }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    listFirstPassesForJobs: (c: unknown, ids: string[]) => forJobs(fake.firstPasses, c, ids),
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listCvStatusesForJobs: (c: unknown, of: Map<string, string[]>) =>
      forJobs((each, id) => fake.cvs(each, id, of.get(id)), c, [...of.keys()]),
    listOpenRequestsForJobs: (c: unknown, ids: string[]) => forJobs(fake.requests, c, ids),
    listCvMentionsForJobs: (c: unknown, of: Map<string, unknown>) =>
      forJobs((each, id) => fake.mentions(each, id, of.get(id)), c, [...of.keys()]),
  }),
}));
const fileNames = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => new Map<string, string>()));
vi.mock('@/server/env', () => ({ env: () => ({ CV_PARSE_STUCK_MINUTES: 10 }) }));
vi.mock('@/server/files', () => ({ getFiles: () => ({ files: { fileNames } }) }));
vi.mock('@credalent/observability', () => ({ log: { error: vi.fn() } }));

const fatima = {
  applicationId: 'a-fatima',
  personId: 'p-fatima',
  displayName: 'Fatima Al Hammadi',
  submittedToClientAt: null,
  arrivals: [{ source: 'linkedin', receivedAt: new Date('2026-11-14T08:00:00.000Z') }],
};
const passed = {
  status: 'ready',
  firstPasses: [
    {
      candidateId: 'p-fatima',
      resultId: 'r1',
      backed: 3,
      mustHaves: [1, 2, 3].map((i) => ({ competencyId: `c${i}`, status: 'backed', itemIds: [] })),
      nextStep: 'assess_fully',
      restsOn: { source: 'cv_only' },
    },
  ],
};

afterEach(() => vi.clearAllMocks());

const names = (data: Awaited<ReturnType<typeof loadInbox>>) =>
  data?.rows[0]?.firstPass.status === 'done' ? data.rows[0].firstPass.mustHaves.map((m) => m.name) : [];

const person = (personId: string) => ({ ...fatima, applicationId: `a-${personId}`, personId });

const added = (personId: string, minutesAgo: number) => ({
  ...person(personId),
  displayName: 'Unnamed applicant',
  arrivals: [{ source: 'linkedin', receivedAt: new Date(Date.now() - minutesAgo * 60_000), cvHash: 'h' }],
});
const cv = (id: string, over: object) => ({ sourceId: `src-${id}`, fileId: `file-${id}`, ...over });

describe('loadInbox', () => {
  // AIV-P2-219, "Same email, new CV": archived by another group on 1 Nov, added by her on 14 Nov.
  // SAFETY: mutation check: skipped dropEarlierArchives -> this test failed (the row said "Was archived on 1 Nov")
  it('a recruiter in a group is not told of an archive from before the first application she sees', async () => {
    const grouped = ctx as { reach?: object };
    grouped.reach = { jobIds: ['j-qa'], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    const archivedOn = new Date('2026-11-01T08:00:00.000Z');
    fake.list.mockResolvedValue([{ ...fatima, wasArchivedAt: archivedOn }]);
    fake.firstPasses.mockResolvedValue(passed);
    const everyone = ofPeople.getMockImplementation();
    const seenSince = (day: string) =>
      ofPeople.mockResolvedValue([{ personId: 'p-fatima', stage: 'new', receivedAt: new Date(day) } as never]);
    seenSince('2026-11-14T08:00:00.000Z');
    try {
      expect((await loadInbox())?.rows[0]?.wasArchivedAt).toBeUndefined();
      // Archived while she had her: the note is hers to read.
      seenSince('2026-10-20T08:00:00.000Z');
      expect((await loadInbox())?.rows[0]?.wasArchivedAt).toEqual(archivedOn);
    } finally {
      delete grouped.reach;
      if (everyone) ofPeople.mockImplementation(everyone);
    }
    // Anyone not in a group reads it as before.
    expect((await loadInbox())?.rows[0]?.wasArchivedAt).toEqual(archivedOn);
  });

  it('reads every open job of the active workspace, never a closed one', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([
      { id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' },
      { id: 'j-old', title: 'Data Engineer', stage: 'closed' },
    ]);
    fake.list.mockResolvedValue([fatima]);
    fake.firstPasses.mockResolvedValue(passed);
    const data = await loadInbox();
    expect(fake.list.mock.calls.map(([, jobId]) => jobId)).toEqual(['j-qa']);
    expect(data?.rows.map((r) => [r.name, r.jobTitle])).toEqual([['Fatima Al Hammadi', 'QA Automation Engineer']]);
    expect(data?.rows[0]?.needsLook).toBe(false);
    // The sidebar's count reads neither CV statuses nor first passes; the page reads both.
    expect(fake.cvs).not.toHaveBeenCalled();
    expect(fake.firstPasses).not.toHaveBeenCalled();
    expect((await loadInbox({ needsLook: true }))?.worth).toEqual(['p-fatima']);
    expect(fake.firstPasses.mock.calls.map(([, jobId]) => jobId)).toEqual(['j-qa']);
  });

  // AIV-P1-267: "N need a look" on Add CVs opens this view.
  it('marks a person whose CV for the job could not be read, or failed, as needing a look', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    fake.list.mockResolvedValue([fatima]);
    fake.firstPasses.mockResolvedValue(passed);
    fake.cvs.mockResolvedValueOnce([{ candidateId: 'p-fatima', cv: { status: 'unreadable' }, mappingFailed: null }]);
    const data = await loadInbox({ needsLook: true });
    expect(fake.cvs.mock.calls.map(([, jobId, ids]) => [jobId, ids])).toEqual([['j-qa', ['p-fatima']]]);
    expect(data?.rows[0]?.needsLook).toBe(true);
    // AIV-P1-527: the page's "In N jobs" is the person's live applications everywhere; the sidebar's count skips the read.
    expect(data?.rows[0]?.jobs).toBe(3);
    expect((await loadInbox())?.rows[0]?.jobs).toBe(1);
    expect(ofPeople).toHaveBeenCalledOnce();
  });

  it('names the must-haves from the approved scoring guide; the sidebar count reads no guide', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    fake.list.mockResolvedValue([fatima]);
    fake.firstPasses.mockResolvedValue(passed);
    expect(names(await loadInbox({ needsLook: true }))).toEqual(['Test automation design', null, null]);
    expect(fake.rubric).toHaveBeenCalledTimes(1);
    await loadInbox();
    expect(fake.rubric).toHaveBeenCalledTimes(1);
    // A job with no approved guide: the must-haves are numbered.
    fake.rubric.mockResolvedValueOnce(null as never);
    expect(names(await loadInbox({ needsLook: true }))).toEqual([null, null, null]);
  });

  // AIV-P1-276: the Inbox follows the answer.
  it("marks a person who answered the job's evidence request; the sidebar count does not read requests", async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    fake.list.mockResolvedValue([fatima]);
    fake.firstPasses.mockResolvedValue(passed);
    fake.requests.mockResolvedValueOnce([
      { candidateId: 'p-fatima', status: 'answered', sentAt: null, followUpsSent: 0 },
    ]);
    expect((await loadInbox({ needsLook: true }))?.rows[0]?.answered).toBe(true);
    fake.requests.mockClear();
    expect((await loadInbox())?.rows[0]?.answered).toBe(false);
    expect(fake.requests).not.toHaveBeenCalled();
  });

  // AIV-P2-159: what an unassessed CV says; a person with a first pass keeps today's row and is not asked about.
  it('someone held keeps their mentions while the model has still to parse their CV (AIV-P2-251)', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    const people = ['p-held', 'p-new', 'p-picked'];
    fake.list.mockResolvedValue(people.map((id) => ({ ...person(id), held: id !== 'p-picked' })));
    fake.firstPasses.mockResolvedValue({ status: 'ready', firstPasses: [] });
    fake.cvs.mockResolvedValueOnce(
      people.map((id) => ({
        candidateId: id,
        cv: cv(id, { status: id === 'p-held' ? 'waiting' : 'pending' }),
        mappingFailed: null,
      })),
    );
    fake.terms.mockResolvedValue([{ id: 'c1' }] as never);
    const mustHaves = [{ competencyId: 'c1', name: 'Test automation design', mention: 'mentioned' }];
    fake.mentions.mockResolvedValue(new Map(people.map((id) => [id, { fromCv: id !== 'p-new', mustHaves }])) as never);
    const data = await loadInbox({ needsLook: true });
    expect(Object.fromEntries(data?.rows.map((r) => [r.personId, r.cv?.status]) ?? [])).toEqual({
      'p-held': 'mentions',
      'p-new': 'reading',
      'p-picked': 'reading',
    });
  });

  it('says what each unassessed CV mentions, reading and unreadable first, nothing with no CV', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    const people = ['p-fatima', 'p-parsed', 'p-read', 'p-reading', 'p-bad', 'p-failed', 'p-seeded', 'p-none'];
    fake.list.mockResolvedValue(people.map(person));
    fake.firstPasses.mockResolvedValue(passed);
    fake.cvs.mockResolvedValueOnce(
      (
        [
          ['p-parsed', 'parsed'],
          ['p-read', 'read'],
          ['p-reading', 'pending'],
          ['p-bad', 'unreadable'],
          ['p-failed', 'failed'],
        ] as const
      ).map(([candidateId, status]) => ({
        candidateId,
        cv: { sourceId: `src-${candidateId}`, status },
        mappingFailed: null,
      })),
    );
    const mustHaves = [{ competencyId: 'c1', name: 'Test automation design', mention: 'not_mentioned' }];
    fake.terms.mockResolvedValue([{ id: 'c1' }] as never);
    fake.mentions.mockResolvedValue(
      new Map(people.map((id) => [id, { fromCv: id === 'p-seeded', mustHaves }])) as never,
    );
    const data = await loadInbox({ needsLook: true });
    expect(Object.fromEntries(data?.rows.map((r) => [r.personId, r.cv?.status]) ?? [])).toEqual({
      'p-parsed': 'mentions',
      'p-read': 'mentions',
      'p-reading': 'reading',
      'p-bad': 'needs_look',
      'p-failed': 'needs_look',
      'p-seeded': 'mentions',
    });
    expect(Object.keys(Object.fromEntries(data?.rows.map((r) => [r.personId, 1]) ?? []))).toHaveLength(8);
    // Only a failed read offers "Try again"; an unreadable one would be refused.
    expect(data?.rows.find((r) => r.personId === 'p-failed')?.cv).toEqual({
      status: 'needs_look',
      retrySourceId: 'src-p-failed',
    });
    expect(data?.rows.find((r) => r.personId === 'p-bad')?.cv).toEqual({ status: 'needs_look', unreadable: true });
    // Only those with no first pass are asked about, and the sidebar's count reads nothing of it.
    expect(fake.mentions.mock.calls[0]?.[2]).toEqual({ candidateIds: people.slice(1), mustHaves: [{ id: 'c1' }] });
    fake.mentions.mockClear();
    await loadInbox();
    expect(fake.mentions).not.toHaveBeenCalled();
  });

  // AIV-P1-705: who was just added is there at once, and a read with no result for too long is named.
  it('shows each CV just added while it waits, titled without a word of its file name about the person', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    fake.list.mockResolvedValue([added('p-new', 1), added('p-lost', 11), added('p-read', 2), added('p-stuck', 30)]);
    fake.firstPasses.mockResolvedValue({ status: 'ready', firstPasses: [] });
    fake.cvs.mockResolvedValueOnce([
      { candidateId: 'p-new', cv: null, mappingFailed: null },
      { candidateId: 'p-lost', cv: null, mappingFailed: null },
      { candidateId: 'p-read', cv: cv('p-read', { status: 'pending' }), mappingFailed: null },
      { candidateId: 'p-stuck', cv: cv('p-stuck', { status: 'failed', stuck: true }), mappingFailed: null },
    ]);
    fileNames.mockResolvedValueOnce(
      new Map([
        ['file-p-read', 'Fatima_Al_Hammadi_+971501234567_fatima@example.com.pdf'],
        ['file-p-stuck', 'Fatima_QA_Engineer_CV.pdf'],
      ]),
    );
    const data = await loadInbox({ needsLook: true });
    expect(Object.fromEntries(data?.rows.map((r) => [r.personId, r.cv]) ?? [])).toEqual({
      'p-new': { status: 'reading' },
      // Nothing took this arrival: there is no read to ask for again.
      'p-lost': { status: 'not_read' },
      'p-read': { status: 'reading' },
      'p-stuck': { status: 'not_read', retrySourceId: 'src-p-stuck', title: 'QA Engineer CV' },
    });
    // SAFETY: mutation check: used the raw file name as the title -> this test failed (the name reached the page)
    expect(JSON.stringify(data)).not.toMatch(/Fatima|Hammadi|971|example\.com|\.pdf/);
  });

  it('titles an unnamed person on two jobs by each job’s own words', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([
      { id: 'j-qa', title: 'QA Engineer', stage: 'collecting_evidence' },
      { id: 'j-ai', title: 'AI Analyst', stage: 'collecting_evidence' },
    ]);
    fake.firstPasses.mockResolvedValue({ status: 'ready', firstPasses: [] });
    fake.list.mockImplementation(async (_ctx: unknown, jobId: string) => [
      { ...added('p-two', jobId === 'j-qa' ? 1 : 2), applicationId: jobId },
    ]);
    fake.cvs.mockImplementation(async () => [
      { candidateId: 'p-two', cv: cv('p-two', { status: 'pending' }), mappingFailed: null },
    ]);
    fileNames.mockResolvedValueOnce(new Map([['file-p-two', 'Fatima_QA_Engineer_AI_Analyst.pdf']]));
    const data = await loadInbox({ needsLook: true });
    // The row shows the job they arrived on last.
    expect(data?.rows.map((r) => [r.jobId, r.cv])).toEqual([['j-qa', { status: 'reading', title: 'QA Engineer' }]]);
    fake.cvs.mockImplementation(async () => []);
  });

  it('is null with no workspace', async () => {
    fake.workspace.mockResolvedValue(null);
    expect(await loadInbox()).toBeNull();
  });
});

describe('countNewApplications', () => {
  it('counts every person with a new application, as the Inbox lists them, not only those worth your time', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-qa', title: 'QA Automation Engineer', stage: 'collecting_evidence' }]);
    fake.list.mockResolvedValue([
      fatima,
      { ...fatima, applicationId: 'a-omar', personId: 'p-omar', displayName: 'Omar Haddad' },
    ]);
    fake.firstPasses.mockResolvedValue(passed);
    expect(await countNewApplications(loadInbox)).toBe(2);
  });

  it('is null when the read fails, so the sidebar shows no count', async () => {
    fake.workspace.mockRejectedValue(new Error('database down'));
    expect(await countNewApplications(loadInbox)).toBeNull();
  });
});
