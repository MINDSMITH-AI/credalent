import { describe, expect, it, vi } from 'vitest';
import { loadCalibrate } from './loadCalibrate.ts';

// AIV-P1-776: Calibrate's "not shown" counts, with the modules and the view builder faked. Synthetic ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001051';
const view = vi.hoisted(() => vi.fn((..._args: unknown[]) => ({ status: 'ready', cards: [] })));
vi.mock('../domain/calibrate.ts', () => ({ calibrateData: view }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn({ userId: 'u1', role: 'recruiter' }) }),
  getWorkspaces: () => ({ authorize: async () => undefined }),
}));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: async () => null }) }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: async () => ({ id: JOB, clientId: null }), getApprovedRubric: async () => null }),
  getApprovedRubricReads: () => ({ approvedRubric: async () => null }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJob: async () => ['sara', 'karim'].map((personId) => ({ personId, stage: 'new' })),
  }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    startCalibration: async () => ({ status: 'started', rubricVersionId: 'v1', people: [] }),
    listRanking: async () => ({
      status: 'ranked',
      rows: [
        { candidateId: 'sara', rank: 1, notYetScored: false },
        { candidateId: 'karim', rank: 2, notYetScored: true },
      ],
    }),
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listCvStatusesForJobs: async () =>
      new Map([
        [
          JOB,
          [{ candidateId: 'karim', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null }],
        ],
      ]),
  }),
}));

describe('loadCalibrate', () => {
  it('counts an empty result on an unreadable CV as not assessed, not as not yet scored', async () => {
    await loadCalibrate(JOB);
    // ...notAssessed, notScored
    expect(view.mock.calls[0]?.slice(-2)).toEqual([1, 0]);
  });
});
