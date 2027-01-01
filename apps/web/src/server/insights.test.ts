import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { rolesEvidence } from './insights.ts';

// AIV-P1-776: Value's "People with evidence" counts as the Jobs list does. Synthetic ids only.
vi.mock('@credalent/audit/composition', () => ({ createAudit: vi.fn() }));
vi.mock('@credalent/insights/composition', () => ({ createInsights: vi.fn() }));
vi.mock('./db', () => ({ getDb: vi.fn() }));
vi.mock('./workspace', () => ({ getWorkspaces: vi.fn() }));
vi.mock('./intake', () => ({
  getIntake: () => ({
    peopleOnJobs: async (_ctx: unknown, ids: string[]) => new Map(ids.map((id) => [id, new Set(['sara', 'karim'])])),
  }),
}));
vi.mock('./jobs', () => ({
  getJobs: () => ({
    listJobsForDesk: async () => [
      { id: 'qa', title: 'QA Automation Engineer', stage: 'round_1', rubric: { approved: true } },
    ],
  }),
  getApprovedRubricReads: () => ({ approvedRubric: async () => ({ id: 'v1', competencies: [] }) }),
}));
vi.mock('./assessment', () => ({
  getAssessment: () => ({
    evidenceByCompetency: async () => ({
      status: 'ranked',
      rubricVersionId: 'v1',
      rows: [
        { candidateId: 'sara', cells: [] },
        { candidateId: 'karim', cells: [] },
        { candidateId: 'removed', cells: [] },
      ],
    }),
    listRanking: async () => ({
      status: 'ranked',
      rows: [
        { candidateId: 'sara', notYetScored: false, skills: [] },
        { candidateId: 'karim', notYetScored: true, skills: [] },
      ],
    }),
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listCvStatusesForJobs: async () =>
      new Map([
        [
          'qa',
          [{ candidateId: 'karim', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null }],
        ],
      ]),
  }),
}));

describe('rolesEvidence', () => {
  it('leaves an empty result on an unreadable CV out of the assessed count', async () => {
    const ctx = { role: 'recruiter', tx: {} } as unknown as WorkspaceContext;
    expect((await rolesEvidence(ctx))[0]?.found).toEqual({ assessed: 1, backed: 0 });
  });

  // AIV-P1-799 (R10). mutation check: kept every matrix row, as it was -> this test failed (3 people, not 1)
  it('the thin list is over the same people as the assessed count', async () => {
    const ctx = { role: 'recruiter', tx: {} } as unknown as WorkspaceContext;
    expect((await rolesEvidence(ctx))[0]?.ranked.map((r) => r.candidateId)).toEqual(['sara']);
  });
});
