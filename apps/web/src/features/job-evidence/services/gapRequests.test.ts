import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftGapRequests, loadGapPreview } from './gapRequests.ts';

// AIV-P2-119: the preview reads, only the confirm writes. The drafting itself runs on PostgreSQL in
// tests/integration/src/evidence-gap-requests.test.ts. Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-9000-000000002119';
const MARIA = '0190d4a2-0000-7000-9000-00000000c001';
const LLM = '0190d4a2-0000-7000-9000-00000000c0e1';
const fake = vi.hoisted(() => ({
  draft: vi.fn(),
  authorize: vi.fn(),
  getJob: vi.fn(),
  /** Set for a recruiter in a group. */
  reach: undefined as object | undefined,
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listHiresForJobs: async () => new Map() }) }));
vi.mock('@/server/workspace', () => ({
  // As the real one: the job the action names goes to the policy, then the handler runs.
  workspaceAction:
    (
      action: string,
      handler: (ctx: object, input: unknown) => Promise<unknown>,
      { resource }: { resource?: (ctx: object, input: unknown) => Promise<unknown> },
    ) =>
    async (input: unknown) => {
      const ctx = { tx: {}, workspaceId: 'w1', ...(fake.reach && { reach: fake.reach }) };
      await fake.authorize(ctx, action, await resource?.(ctx, input));
      return handler(ctx, input);
    },
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: fake.getJob }),
  getApprovedRubricReads: () => ({
    approvedRubric: async () => ({ id: 'v1', competencies: [{ id: LLM, name: 'LLM systems in production' }] }),
  }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    listRanking: async () => ({
      status: 'ranked',
      rubricVersionId: 'v1',
      rows: [{ candidateId: MARIA, missingCritical: [LLM] }],
    }),
    listSkillScores: async () => [],
  }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJob: async () => [{ personId: MARIA, displayName: 'Maria Santos', stage: 'new' }],
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listSkillAsks: async () => [],
    listOpenRequests: async () => [],
    createDraftRequests: fake.draft,
  }),
}));

beforeEach(() => {
  fake.draft.mockReset().mockResolvedValue({ drafted: [MARIA], skipped: [] });
  fake.reach = undefined;
  fake.getJob.mockReset().mockImplementation(async (_ctx: unknown, id: string) => ({ id, clientId: null }));
  // The policy's rule for a recruiter in a group: `candidate.create` needs a job named.
  fake.authorize.mockReset().mockImplementation(async (ctx: WorkspaceContext, _action: string, job?: object) => {
    if (ctx.reach && !job) throw new ForbiddenError();
  });
});

describe('Feature: Draft evidence requests for every unmet mandatory competency on a job', () => {
  // The same on PostgreSQL: tests/integration/src/gap-preview.test.ts.
  it('Scenario: A request is a preview: opening it drafts nothing', async () => {
    expect(await loadGapPreview({ jobId: JOB })).toMatchObject({
      status: 'ready',
      people: [{ name: 'Maria Santos', competencies: [{ name: 'LLM systems in production' }] }],
    });
    expect(fake.draft).not.toHaveBeenCalled();
  });

  it('Scenario: Confirm drafts exactly what was ticked', async () => {
    const picks = [{ candidateId: MARIA, competencyIds: [LLM], skillIds: [] }];
    expect(await draftGapRequests({ jobId: JOB, picks })).toEqual({
      status: 'drafted',
      candidates: [{ candidateId: MARIA, name: 'Maria Santos' }],
      skipped: [],
    });
    expect(fake.draft).toHaveBeenCalledExactlyOnceWith(expect.anything(), JOB, picks);
  });

  it('names who was not drafted for, and why', async () => {
    fake.draft.mockResolvedValue({ drafted: [], skipped: [{ candidateId: MARIA, reason: 'open_request' }] });
    expect(
      await draftGapRequests({ jobId: JOB, picks: [{ candidateId: MARIA, competencyIds: [LLM], skillIds: [] }] }),
    ).toEqual({ status: 'drafted', candidates: [], skipped: [{ name: 'Maria Santos', reason: 'open_request' }] });
  });
});

// AIV-P2-219 (ADR-029 point 11).
describe('for a recruiter in a group', () => {
  const picks = [{ candidateId: MARIA, competencyIds: [LLM], skillIds: [] }];
  beforeEach(() => {
    fake.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
  });

  // SAFETY: mutation check: removed `resource` from the preview action -> this test failed (403 on her own job)
  it('the preview and the drafts name the job to the policy on her own job', async () => {
    expect(await loadGapPreview({ jobId: JOB })).toMatchObject({ status: 'ready' });
    expect(await draftGapRequests({ jobId: JOB, picks })).toMatchObject({ status: 'drafted' });
    expect(fake.authorize.mock.calls.map(([, action, job]) => [action, job])).toEqual([
      ['candidate.create', { jobId: JOB, clientId: null }],
      ['candidate.create', { jobId: JOB, clientId: null }],
    ]);
  });

  it('a job outside her reach is the 403 page, and nothing is read or drafted', async () => {
    // Row-level security hides the job from her.
    fake.getJob.mockResolvedValue(null);
    await expect(loadGapPreview({ jobId: JOB })).rejects.toThrow();
    await expect(draftGapRequests({ jobId: JOB, picks })).rejects.toThrow();
    expect(fake.authorize).not.toHaveBeenCalled();
    expect(fake.draft).not.toHaveBeenCalled();
  });
});
