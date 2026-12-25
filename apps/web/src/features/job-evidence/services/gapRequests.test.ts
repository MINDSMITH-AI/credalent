import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftGapRequests, loadGapPreview } from './gapRequests.ts';

// AIV-P2-119: the preview reads, only the confirm writes. The drafting itself runs on PostgreSQL in
// tests/integration/src/evidence-gap-requests.test.ts. Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-9000-000000002119';
const MARIA = '0190d4a2-0000-7000-9000-00000000c001';
const LLM = '0190d4a2-0000-7000-9000-00000000c0e1';
const fake = vi.hoisted(() => ({ draft: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/workspace', () => ({
  workspaceAction: (_action: string, handler: (ctx: object, input: unknown) => Promise<unknown>) => (input: unknown) =>
    handler({ tx: {}, workspaceId: 'w1' }, input),
}));
vi.mock('@/server/jobs', () => ({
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
});

describe('Feature: Draft evidence requests for every unmet mandatory competency on a job', () => {
  // SAFETY: mutation check: called createDraftRequests from the preview (gapRequests.ts) -> this test failed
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
