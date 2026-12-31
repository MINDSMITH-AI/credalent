import { AiUnavailable, BudgetExceeded, ContentFiltered, SchemaMismatch, UncitedOutput } from '@credalent/ai';
import { ForbiddenError, type Role } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftCompetencies } from './draftCompetencies.ts';

// Feature: Draft competencies from the job description (AIV-P1-008), the server action. Synthetic data only.

let role: Role = 'recruiter';
const ctx = () => ({ userId: 'u1', workspaceId: 'w1', role, tx: {} });
const authorize = vi.fn(async (c: { role: Role }, action: string) => {
  if (action !== 'job.create' || (c.role !== 'admin' && c.role !== 'recruiter')) throw new ForbiddenError();
});
const draft = vi.fn();
const detect = vi.fn();
const proposeSkills = vi.fn();
const getLibrary = vi.fn();
const createJob = vi.fn();
const extract = vi.fn();
let hiringFocus = '';
let fallbackOffered = false;

vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize }),
  inActiveWorkspace: async (fn: (c: ReturnType<typeof ctx>) => Promise<unknown>) => {
    try {
      return { value: await fn(ctx()) };
    } catch (error) {
      if (error instanceof ForbiddenError) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403', { cause: error });
      throw error;
    }
  },
}));
vi.mock('./newJobOptions.ts', () => ({
  newJobOptions: async (c: ReturnType<typeof ctx>) => {
    await authorize(c, 'job.create');
    return { clients: null, hiringFocus };
  },
}));
vi.mock('@/server/jobs', () => ({
  getDetailsExtraction: () => ({ extractDetails: extract }),
  getCompetencyDrafting: () => ({ draftCompetencies: draft }),
  getDomainDetection: () => ({ detectDomain: detect }),
  getSkillProposing: () => ({ proposeFromDescription: proposeSkills }),
  getLibrary: () => ({ getLibrary }),
  getJobs: () => ({ createJob }),
  getCatalogue: () => ({
    getPublishedCatalogue: async () => {
      const { CATALOGUE_V1 } = await import('@/test/catalogue-v1.ts');
      if (!fallbackOffered) return CATALOGUE_V1;
      const [first] = CATALOGUE_V1.jobTypes;
      return { ...CATALOGUE_V1, jobTypes: [...CATALOGUE_V1.jobTypes, { ...first, key: 'other_role' }] };
    },
  }),
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const description = 'You will build the eval sets and retrieval metrics that decide what we ship.';
const job = { jobType: 'ai_llm_engineering', title: 'Senior AI Engineer', description };
const submit = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return draftCompetencies(data);
};
const start = description.indexOf('build');

beforeEach(() => {
  vi.clearAllMocks();
  role = 'recruiter';
  hiringFocus = '';
  fallbackOffered = false;
  detect.mockResolvedValue({ domain: 'none', citations: [], regions: [] });
  proposeSkills.mockResolvedValue({ skills: [], proposed: 0 });
  getLibrary.mockResolvedValue({
    skills: [
      { key: 'rag_evaluation', name: 'RAG evaluation', origin: 'platform', definition: { aliases: ['RAG evals'] } },
      { key: 'acme_ranking', name: 'Acme ranking', origin: 'new', definition: { aliases: [] } },
    ],
  });
  draft.mockResolvedValue({
    leftOutNonSkill: false,
    leftOut: null,
    notes: [],
    competencies: [
      {
        name: 'Retrieval and evaluation',
        evidenceExpected: 'Eval sets and retrieval metrics, and how they changed decisions',
        weightPercent: 20,
        levelNeeded: 4,
        type: 'mandatory',
        origin: 'from_description',
        citations: [{ sourceId: 'description', quote: 'build the eval sets', start, end: start + 19 }],
      },
    ],
    suggestions: [
      {
        name: 'Product judgement',
        evidenceExpected: 'Product decisions they shaped from evals or merchant feedback',
        weightPercent: 15,
        levelNeeded: 3,
        type: 'desirable',
        origin: 'suggested_by_aivera',
        why: 'Your evals decide what ships, but the description does not ask for judging what merchants need.',
        citations: [{ sourceId: 'description', quote: 'decide what we ship', start: start + 47, end: start + 66 }],
      },
    ],
  });
});

describe('draftCompetencies (server action)', () => {
  it('drafts from the job type, title and description only, with the cited sentence, and saves nothing', async () => {
    const result = await submit({ ...job, team: 'Engineering', location: 'DIFC, Dubai' });
    expect(draft).toHaveBeenCalledWith('w1', { ...job, seniority: null }, expect.objectContaining({ version: 1 }));
    expect(result).toEqual({
      status: 'drafted',
      competencies: [
        expect.objectContaining({
          name: 'Retrieval and evaluation',
          origin: 'from_description',
          excerpts: [{ text: description, start, end: start + 19 }],
        }),
        // The suggestions follow the drafted competencies, each with its why and its cited sentence (AIV-P1-009).
        expect.objectContaining({
          name: 'Product judgement',
          origin: 'suggested_by_aivera',
          why: 'Your evals decide what ships, but the description does not ask for judging what merchants need.',
          excerpts: [{ text: description, start: start + 47, end: start + 66 }],
        }),
      ],
      leftOutNonSkill: false,
      leftOutLine: null,
      guardNotes: [],
      jobType: 'ai_llm_engineering',
      industry: null,
      skills: [],
      skillsForReview: 0,
    });
    expect(detect).toHaveBeenCalledWith(
      'w1',
      { ...job, location: 'DIFC, Dubai' },
      expect.objectContaining({ version: 1 }),
    );
    // Scenario: Nothing is saved by drafting.
    expect(createJob).not.toHaveBeenCalled();
  });

  // AIV-P1-560 Scenario: The draft only proposes catalogue skills; AIV-P1-696: for each drafted competency.
  it("matches the description against the workspace's own library and gives each competency its skills", async () => {
    const under = ['Retrieval and evaluation'];
    proposeSkills.mockResolvedValue({
      skills: [
        { key: 'acme_ranking', name: 'Acme ranking', competencies: under, quote: description },
        { key: 'not_in_library', name: 'Gone', competencies: under, quote: description },
        { key: null, name: 'Ranking metrics', competencies: ['Product judgement'], suggested: true },
      ],
      proposed: 1,
    });
    const result = await submit(job);
    expect(proposeSkills).toHaveBeenCalledWith(
      'w1',
      {
        jobType: 'ai_llm_engineering',
        title: 'Senior AI Engineer',
        description,
        // The drafted competencies and the suggestions, in the order the page shows them.
        competencies: [
          { name: 'Retrieval and evaluation', evidenceExpected: expect.any(String), citations: expect.any(Array) },
          { name: 'Product judgement', evidenceExpected: expect.any(String), citations: expect.any(Array) },
        ],
      },
      expect.objectContaining({ version: 1 }),
      [
        { key: 'rag_evaluation', name: 'RAG evaluation', source: 'platform', aliases: ['RAG evals'] },
        { key: 'acme_ranking', name: 'Acme ranking', source: 'workspace', aliases: [] },
      ],
    );
    // A private skill matches under its competency; a key outside the library is dropped; a suggestion waits to be
    // picked; the one name outside the catalogue is counted for the recruiter's "needs platform review" line.
    expect(result).toMatchObject({
      skills: [
        {
          key: 'acme_ranking',
          source: 'workspace',
          name: 'Acme ranking',
          competency: 'Retrieval and evaluation',
          quote: description,
        },
        { key: null, name: 'Ranking metrics', competency: 'Product judgement', suggested: true },
      ],
      skillsForReview: 1,
    });
  });

  it('waits for a slow skill search and keeps what it found (AIV-P1-696)', async () => {
    vi.useFakeTimers();
    try {
      const found = { key: 'acme_ranking', name: 'Acme ranking', competencies: ['Retrieval and evaluation'] };
      proposeSkills.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ skills: [found], proposed: 0 }), 6000)),
      );
      const result = submit(job);
      await vi.advanceTimersByTimeAsync(6000);
      expect(await result).toMatchObject({ skills: [{ key: 'acme_ranking', competency: 'Retrieval and evaluation' }] });
      expect(await result).not.toHaveProperty('skillsUnavailable');
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for skills only once the competencies are drafted', async () => {
    await submit(job);
    expect(draft.mock.invocationCallOrder[0]).toBeLessThan(proposeSkills.mock.invocationCallOrder[0] ?? 0);
  });

  it('a proposal that fails, an outage or a bug, never fails the draft', async () => {
    proposeSkills.mockRejectedValue(new Error('provider down'));
    expect(await submit(job)).toMatchObject({ status: 'drafted' });
    proposeSkills.mockImplementation(() => {
      throw new Error('not configured');
    });
    expect(await submit(job)).toMatchObject({ status: 'drafted' });
  });

  it('says detection failed when the answer was refused or rejected, not only when it threw (AIV-P1-688)', async () => {
    proposeSkills.mockResolvedValue({ skills: [], proposed: 0, failed: true });
    expect(await submit(job)).toMatchObject({ status: 'drafted', skillsUnavailable: true });
    proposeSkills.mockResolvedValue({ skills: [], proposed: 0 });
    expect(await submit(job)).not.toHaveProperty('skillsUnavailable');
  });

  // SAFETY: mutation check: removed the authorize(ctx, 'job.create') call -> this test failed (draft ran)
  it.each(['interviewer', 'hiring_owner'] as const)('refuses a %s with 403 and calls no model', async (r) => {
    role = r;
    await expect(submit(job)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(draft).not.toHaveBeenCalled();
    expect(detect).not.toHaveBeenCalled();
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  // Feature: Suggest an industry's competencies (AIV-P1-064): the detected industry and its cited sentence.
  it('returns the detected industry with its cited sentence, and no regions', async () => {
    const at = description.indexOf('decide what we ship');
    detect.mockResolvedValueOnce({
      domain: 'payments_fintech',
      citations: [{ sourceId: 'description', quote: 'decide what we ship', start: at, end: at + 19 }],
      regions: [{ region: 'uae', citations: [{ sourceId: 'location', quote: 'Dubai', start: 6, end: 11 }] }],
    });
    await expect(submit({ ...job, location: 'DIFC, Dubai' })).resolves.toMatchObject({
      status: 'drafted',
      industry: { key: 'payments_fintech', excerpts: [{ text: description, start: at, end: at + 19 }] },
    });
  });

  it.each([
    ['the AI service fails', new AiUnavailable('jobs.detectDomain', 'http 500')],
    ['the daily budget is used', new BudgetExceeded('jobs.detectDomain', 'w1')],
  ])('when detecting the industry %s, the draft still shows, with no industry', async (_case, error) => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    detect.mockRejectedValueOnce(error);
    await expect(submit(job)).resolves.toMatchObject({ status: 'drafted', industry: null });
    expect(log.mock.calls.join('')).not.toContain('eval sets');
    log.mockRestore();
  });

  it('a detection bug is not hidden as "no industry"', async () => {
    detect.mockRejectedValueOnce(new TypeError('bug'));
    await expect(submit(job)).resolves.toEqual({ status: 'failed' });
  });

  // AIV-P1-670 Scenario: Pasting a job description fills the job fields.
  it('reads the details with the first draft and drafts from the title it read', async () => {
    const found = {
      title: { value: 'Senior AI Engineer', quote: 'Senior AI Engineer' },
      company: { value: 'Meridian Digital', quote: 'Meridian Digital' },
      location: { value: 'Dubai', quote: 'Dubai' },
      workMode: { value: 'on_site', quote: 'on-site' },
    };
    extract.mockResolvedValue(found);
    const result = await submit({ description, extract: '1' });
    expect(extract).toHaveBeenCalledWith('w1', description);
    expect(draft).toHaveBeenCalledWith(
      'w1',
      expect.objectContaining({ title: 'Senior AI Engineer', jobType: 'ai_llm_engineering' }),
      expect.anything(),
    );
    expect(result).toMatchObject({
      status: 'drafted',
      details: {
        status: 'read',
        values: { title: 'Senior AI Engineer', location: 'Dubai', workMode: 'on_site' },
      },
    });
  });

  // AIV-P1-775 (F6). SAFETY: mutation check: `withCloseDay` not applied -> this test failed
  it('fills the day applications close from the description, never as the start date', async () => {
    extract.mockResolvedValue({
      title: { value: 'Senior AI Engineer', quote: 'Senior AI Engineer' },
      company: null,
      location: null,
      workMode: null,
      facts: { startDate: '31 Jan 2027' },
    });
    const result = await submit({ description: `${description}\nApplications close on 31 Jan 2027.`, extract: '1' });
    expect(result).toMatchObject({ details: { values: { applicationsCloseOn: '2027-01-31' } } });
    expect(result).not.toHaveProperty('details.values.startDate');
  });

  it('reads nothing again on a redraft, and never overwrites what the recruiter typed', async () => {
    const result = await submit(job);
    expect(extract).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('details');
    extract.mockResolvedValue({
      title: { value: 'Other', quote: 'Other' },
      company: null,
      location: null,
      workMode: null,
    });
    await submit({ ...job, extract: '1' });
    expect(draft).toHaveBeenLastCalledWith(
      'w1',
      expect.objectContaining({ title: 'Senior AI Engineer' }),
      expect.anything(),
    );
  });

  // AIV-P1-670 Scenario: The AI is unavailable.
  it.each([
    new AiUnavailable('jobs.extractDetails', 'http 500'),
    new BudgetExceeded('jobs.extractDetails', 'w1'),
    new SchemaMismatch('jobs.extractDetails', []),
  ])('an extraction that fails (%s) fills nothing and the draft still runs', async (error) => {
    extract.mockRejectedValue(error);
    const result = await submit({ ...job, extract: '1' });
    expect(result).toMatchObject({ status: 'drafted', details: { status: 'unavailable' } });
    expect(draft).toHaveBeenCalled();
  });

  // AIV-P1-691 Scenario: The recruiter is never left at a dead end.
  it('drafts a job nothing matches against the fallback job type', async () => {
    fallbackOffered = true;
    extract.mockResolvedValue({ title: { value: 'Hotel Night Manager', quote: 'Hotel Night Manager' } });
    await expect(submit({ description, extract: '1' })).resolves.toMatchObject({
      status: 'drafted',
      jobType: 'other_role',
    });
    expect(draft).toHaveBeenCalledWith('w1', expect.objectContaining({ jobType: 'other_role' }), expect.anything());
  });

  // A failed or empty details read is not "nothing matches": the fallback would pin a type the title never ruled out.
  it('asks for the job type when no title is known, even with the fallback offered', async () => {
    fallbackOffered = true;
    extract.mockRejectedValue(new AiUnavailable('jobs.extractDetails', 'http 500'));
    await expect(submit({ description, extract: '1' })).resolves.toMatchObject({ status: 'needsJobType' });
    expect(draft).not.toHaveBeenCalled();
  });

  it('with no job type to draft for and no fallback offered, asks for one and drafts nothing', async () => {
    extract.mockResolvedValue({ title: null, company: null, location: null, workMode: null });
    await expect(submit({ description, extract: '1' })).resolves.toEqual({
      status: 'needsJobType',
      details: { status: 'read', values: {} },
    });
    expect(draft).not.toHaveBeenCalled();
    // The workspace's hiring focus is the fallback.
    hiringFocus = 'ai_llm_engineering';
    await expect(submit({ description, extract: '1' })).resolves.toMatchObject({ status: 'drafted' });
  });

  // SAFETY: mutation check: called newJobOptions with the role forced to admin in draftCompetencies.ts -> this test failed (details read)
  it('reads no details for a member who may not draft', async () => {
    role = 'interviewer';
    await expect(submit({ ...job, extract: '1' })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(extract).not.toHaveBeenCalled();
  });

  it('calls no model without a description', async () => {
    await expect(submit({ ...job, description: '  ' })).resolves.toEqual({ status: 'empty' });
    expect(draft).not.toHaveBeenCalled();
  });

  it.each([
    ['the AI service fails', new AiUnavailable('jobs.draftCompetencies', 'http 500'), 'failed'],
    ['the answer is rejected twice', new UncitedOutput('jobs.draftCompetencies'), 'failed'],
    [
      'the content filter refuses the description',
      new ContentFiltered('jobs.draftCompetencies', 'jailbreak'),
      'failed',
    ],
    ['the daily budget is used', new BudgetExceeded('jobs.draftCompetencies', 'w1'), 'budget'],
  ])('when %s, shows a recoverable state and logs no description', async (_case, error, status) => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    draft.mockRejectedValueOnce(error);
    await expect(submit(job)).resolves.toEqual({ status });
    expect(log.mock.calls.join('')).not.toContain('eval sets');
    log.mockRestore();
  });

  // AIV-P1-082 scenario 3: the failure log names the rule, never content.
  // SAFETY: mutation check: dropped the credalent.ai.schema_rules field from the "draft failed" line -> this test failed
  it('a rejected answer logs which schema rule it broke on "draft failed", and never the title or description', async () => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    draft.mockRejectedValueOnce(
      new SchemaMismatch('jobs.draftCompetencies', ['competencies.0.evidenceExpected:too_big']),
    );
    await expect(submit(job)).resolves.toEqual({ status: 'failed' });
    const written = log.mock.calls.join('');
    expect(written).toContain('"credalent.ai.schema_rules":"competencies.0.evidenceExpected:too_big"');
    expect(written).toContain('draft failed');
    expect(written).not.toContain('eval sets');
    expect(written).not.toContain('Senior AI Engineer');
    log.mockRestore();
  });
});
