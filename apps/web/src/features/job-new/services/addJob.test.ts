import { pdf } from '@credalent/documents/fixtures';
import { ForbiddenError, type Role } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialNewJobState } from '../domain/jobNew.ts';
import { addJob } from './addJob.ts';

const owner = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const interviewer = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const client = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d';
let role: Role = 'recruiter';
const ctx = () => ({ userId: 'u1', workspaceId: 'w1', role, tx: {} });

const workspaces = {
  authorize: vi.fn(async (c: { role: Role }) => {
    if (c.role !== 'admin' && c.role !== 'recruiter') throw new ForbiddenError();
  }),
  getWorkspace: vi.fn(),
  listMembers: vi.fn(async () => [
    { userId: owner, workspaceId: 'w1', role: 'hiring_owner', status: 'active' },
    { userId: interviewer, workspaceId: 'w1', role: 'interviewer', status: 'active' },
  ]),
  listClients: vi.fn(async () => [{ id: client, name: 'Falcon Pay', archivedAt: null }]),
};
const createJobWithDraftRubric = vi.fn(async (..._args: unknown[]) => ({
  job: { id: 'j1' },
  rubricVersion: { id: 'v1' },
}));

const savedForRequest = vi.fn(async (..._args: unknown[]) => false);

// As in server/workspace.ts: a refused role renders the 403 page.
// The plan allows everything here unless a test says otherwise; the guards have their own tests.
const featureLock = vi.fn(async (..._args: unknown[]): Promise<object | null> => null);
vi.mock('@/server/features', () => ({
  featureLock: (...args: unknown[]) => featureLock(...args),
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => workspaces,
  inActiveWorkspace: async (fn: (c: ReturnType<typeof ctx>) => Promise<unknown>) => {
    try {
      return { value: await fn(ctx()) };
    } catch (error) {
      if (error instanceof ForbiddenError) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403', { cause: error });
      throw error;
    }
  },
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({ getUser: async (id: string) => ({ id, email: 'hassan@example.com', displayName: null }) }),
}));
const storeUpload = vi.fn(async (..._args: unknown[]) => 'f1');
let storage: { files: { storeUpload: typeof storeUpload } } | null = { files: { storeUpload } };
vi.mock('@/server/files', () => ({ getFiles: () => storage }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ createJobWithDraftRubric, savedForRequest }),
  getCatalogue: () => ({
    getPublishedCatalogue: async () => ({
      ...(await import('@/test/catalogue-v1.ts')).CATALOGUE_V1,
      skills: [{ key: 'rag_evaluation', name: 'RAG evaluation', aliases: [{ alias: 'RAG evals' }] }],
    }),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const competency = {
  name: 'Arabic and bilingual NLP',
  evidenceExpected: 'Work on Arabic or bilingual text',
  weightPercent: 10,
  levelNeeded: 2,
  type: 'desirable',
  origin: 'suggested_by_aivera',
};
const rubric = JSON.stringify([competency]);
const requestId = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60';
const submit = (fields: Record<string, string>) => {
  const data = new FormData();
  data.set('rubric', rubric);
  data.set('requestId', requestId);
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return addJob(initialNewJobState(''), data);
};
const job = { jobType: 'ai_llm_engineering', title: 'Senior AI Engineer', description: 'LLM systems in production.' };

beforeEach(() => {
  vi.clearAllMocks();
  role = 'recruiter';
  workspaces.getWorkspace.mockResolvedValue({ type: 'in_house', synthetic: true, hiringFocus: 'sales' });
});

describe('addJob (server action)', () => {
  // SAFETY: mutation check: removed the featureLock call from addJob -> this test failed (the job was created)
  it('at the live jobs limit saves nothing and says so (AIV-P5-070)', async () => {
    featureLock.mockResolvedValueOnce({ error: 'quota_reached', feature: 'core.jobs' });
    await expect(submit(job)).resolves.toMatchObject({ saved: false, error: 'quota_reached', feature: 'core.jobs' });
    expect(featureLock).toHaveBeenCalledWith(expect.anything(), 'core.jobs');
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: returned the lock without asking savedForRequest -> this test failed
  it('a double submit of the job that filled the limit reads saved, not refused', async () => {
    featureLock.mockResolvedValueOnce({ error: 'quota_reached', feature: 'core.jobs' });
    savedForRequest.mockResolvedValueOnce(true);
    await expect(submit(job)).resolves.toMatchObject({ saved: true, error: null, jobId: 'j1' });
    expect(savedForRequest).toHaveBeenCalledWith(expect.anything(), requestId);
  });

  it('saves the job and its scoring guide, synthetic from the workspace, never the form, and shows the saved state', async () => {
    await expect(submit({ ...job, hiringOwnerUserId: owner, synthetic: 'false' })).resolves.toMatchObject({
      saved: true,
      jobId: 'j1',
      rubricVersionId: 'v1',
      error: null,
    });
    expect(createJobWithDraftRubric).toHaveBeenCalledWith(expect.objectContaining({ role: 'recruiter' }), {
      ...job,
      team: null,
      clientId: null,
      location: null,
      hiringOwnerUserId: owner,
      notes: null,
      workPattern: null,
      applicationsCloseOn: null,
      seniority: null,
      synthetic: true,
      // Scenario: Kept suggestions are marked (AIV-P1-009): the origin reaches the jobs module as posted.
      competencies: [{ ...competency, packKey: null, packVersion: null }],
      // AIV-P1-481: the page's id for this save, so a double submit creates one job.
      skills: [],
      requestId,
    });
  });

  // AIV-P1-560, AIV-P1-696: the ticked skills go with the job, each under every competency of the saved rubric it sits
  // under (the first when they were all renamed or removed), desirable at level 3, with no weight.
  it('saves the ticked skills under the competencies of the rubric they sit under', async () => {
    const skills = JSON.stringify([
      { key: 'rag_evaluation', source: 'platform', competencies: [competency.name.toUpperCase(), 'Search quality'] },
      { key: 'acme_ranking', source: 'workspace', competencies: ['A competency that was removed'] },
    ]);
    await submit({ ...job, rubric: JSON.stringify([competency, { ...competency, name: 'Search quality' }]), skills });
    expect(createJobWithDraftRubric).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        skills: [
          {
            skillKey: 'rag_evaluation',
            source: 'platform',
            competencies: [competency.name, 'Search quality'],
            levelNeeded: 3,
            type: 'desirable',
            weightPercent: null,
          },
          {
            skillKey: 'acme_ranking',
            source: 'workspace',
            competencies: [competency.name],
            levelNeeded: 3,
            type: 'desirable',
            weightPercent: null,
          },
        ],
      }),
    );
  });

  // AIV-P1-781 (F75): one need has one level.
  it('starts a skill its competency names at that competency’s level and importance', async () => {
    const named = { ...competency, name: 'Strong RAG evals', levelNeeded: 4, type: 'mandatory' };
    const skills = JSON.stringify([{ key: 'rag_evaluation', source: 'platform', competencies: [named.name] }]);
    await submit({ ...job, rubric: JSON.stringify([named]), skills });
    expect(createJobWithDraftRubric).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ skills: [expect.objectContaining({ levelNeeded: 4, type: 'mandatory' })] }),
    );
  });

  it('refuses skills that are not valid and stores nothing', async () => {
    await expect(
      submit({ ...job, skills: '[{"key":"X","source":"other","competencies":["a"]}]' }),
    ).resolves.toMatchObject({
      error: 'failed',
    });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the requestId check in addJob -> this test failed (job created with no request id)
  it.each([
    ['no request id', null],
    ['a request id that is not a uuid', 'save-1'],
  ])('refuses %s and stores nothing', async (_case, value) => {
    const data = new FormData();
    for (const [key, v] of Object.entries(job)) data.set(key, v);
    data.set('rubric', rubric);
    if (value) data.set('requestId', value);
    await expect(addJob(initialNewJobState(''), data)).resolves.toMatchObject({ error: 'failed', saved: false });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // Scenario: I decide what stays (AIV-P1-064): a kept pack competency reaches the jobs module with its pack.
  it('saves a pack competency with origin domain_pack, its pack key and the catalogue version', async () => {
    const pack = {
      ...competency,
      name: '3-D Secure and SCA flows',
      origin: 'domain_pack',
      packKey: 'payments_fintech',
      packVersion: 1,
    };
    const data = new FormData();
    for (const [key, value] of Object.entries(job)) data.set(key, value);
    data.set('rubric', JSON.stringify([pack]));
    data.set('requestId', requestId);
    await expect(addJob(initialNewJobState(''), data)).resolves.toMatchObject({ saved: true });
    expect(createJobWithDraftRubric).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ competencies: [pack] }),
    );
  });

  // Scenario: Validation (AIV-P1-010): the server refuses what the page would have blocked.
  // SAFETY: mutation check: parseRubric parsed z.array(z.any()) -> the name, level, weight and origin cases failed
  it.each([
    ['no competency', '[]'],
    ['a competency with no name', JSON.stringify([{ ...competency, name: ' ' }])],
    ['a level outside 1 to 5', JSON.stringify([{ ...competency, levelNeeded: 6 }])],
    ['a weight of 0', JSON.stringify([{ ...competency, weightPercent: 0 }])],
    ['an unknown origin', JSON.stringify([{ ...competency, origin: 'imported' }])],
    ['text that is not JSON', 'not json'],
  ])('refuses %s and stores nothing', async (_case, value) => {
    const data = new FormData();
    for (const [key, v] of Object.entries(job)) data.set(key, v);
    data.set('rubric', value);
    data.set('requestId', requestId);
    await expect(addJob(initialNewJobState(''), data)).resolves.toMatchObject({ error: 'failed', saved: false });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed authorize(ctx, 'job.create') from newJobOptions -> this test failed (job created)
  it.each(['interviewer', 'hiring_owner'] as const)('refuses a %s with 403 and saves nothing', async (r) => {
    role = r;
    await expect(submit(job)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  it('asks for a title and saves nothing', async () => {
    await expect(submit({ ...job, title: '' })).resolves.toMatchObject({ errors: { title: true }, error: null });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the offered() check -> this test failed (job saved with the interviewer as owner)
  it('refuses a hiring owner the page did not offer', async () => {
    await expect(submit({ ...job, hiringOwnerUserId: interviewer })).resolves.toMatchObject({ error: 'failed' });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  it("accepts an agency's own client", async () => {
    workspaces.getWorkspace.mockResolvedValue({ type: 'agency', synthetic: true, hiringFocus: 'sales' });
    await expect(submit({ ...job, clientId: client })).resolves.toMatchObject({ saved: true });
    expect(createJobWithDraftRubric).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ clientId: client }),
    );
  });

  it('on a service error keeps what was typed and logs no personal data', async () => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    createJobWithDraftRubric.mockRejectedValueOnce(new Error('duplicate: Senior AI Engineer'));
    // Scenario: Save fails: the edits stay (values here, the rows in the page), and nothing is reported saved.
    await expect(submit(job)).resolves.toMatchObject({
      error: 'failed',
      saved: false,
      values: { title: 'Senior AI Engineer' },
    });
    expect(log.mock.calls.join('')).not.toContain('Senior AI Engineer');
    log.mockRestore();
  });
});

const withFile = (bytes: Uint8Array, name = 'synthetic-job-description.pdf') => {
  const data = new FormData();
  for (const [k, v] of Object.entries({ ...job, rubric: JSON.stringify([competency]), requestId })) data.set(k, v);
  data.set('sourceFile', new File([bytes as BlobPart], name));
  return addJob(initialNewJobState(''), data);
};

// AIV-P1-670: the original file is kept with the job, stored in the save's own transaction and only for a new job.
describe('the source file of the description (AIV-P1-670)', () => {
  const pdfBytes = pdf([{ lines: [[60, 780, 'Senior AI Engineer, synthetic.']] }]);
  beforeEach(() => {
    storage = { files: { storeUpload } };
    storeUpload.mockClear();
  });

  it('hands the jobs module a callback that stores the file, by its bytes and with no name', async () => {
    await expect(withFile(pdfBytes)).resolves.toMatchObject({ saved: true });
    const input = createJobWithDraftRubric.mock.calls.at(-1)?.[1] as { sourceFile?: () => Promise<string> };
    // Nothing is stored until the jobs module asks, which it does only for a new job.
    expect(storeUpload).not.toHaveBeenCalled();
    await expect(input.sourceFile?.()).resolves.toBe('f1');
    expect(storeUpload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        purpose: 'job_description',
        contentType: 'application/pdf',
        fileName: 'job-description.pdf',
        // The reader must not eat the bytes that are stored.
        data: Buffer.from(pdfBytes),
      }),
    );
  });

  // SAFETY: mutation check: removed the `!kind` refusal -> a PNG named .pdf was stored and this test failed
  it('refuses a file that is neither PDF nor Word by its bytes, whatever its name, and saves no job', async () => {
    createJobWithDraftRubric.mockClear();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    await expect(withFile(png, 'renamed.pdf')).resolves.toMatchObject({ saved: false, error: 'failed' });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  it('refuses a file when this environment has no storage, rather than dropping it silently', async () => {
    storage = null;
    createJobWithDraftRubric.mockClear();
    await expect(withFile(pdfBytes)).resolves.toMatchObject({ saved: false, error: 'failed' });
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: moved the file read above newJobOptions in addJob -> this test failed (the interviewer's file was read)
  it('refuses a member without job.create before the posted file is read, and stores nothing', async () => {
    role = 'interviewer';
    const read = vi.spyOn(File.prototype, 'arrayBuffer');
    await expect(withFile(pdfBytes)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(read).not.toHaveBeenCalled();
    expect(createJobWithDraftRubric).not.toHaveBeenCalled();
    expect(storeUpload).not.toHaveBeenCalled();
    read.mockRestore();
  });
});
