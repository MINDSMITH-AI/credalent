import type { RankingRow } from '@credalent/assessment';
import { describe, expect, it, vi } from 'vitest';
import { loadSendShortlist, shortlistIn } from './loadSendShortlist.ts';

// AIV-P1-465: what "Send to Huda" may share is the job's ranking without anyone removed from the job. The rest of the
// send is covered by tests/e2e/src/send-shortlist.spec.ts. Synthetic cast and opaque ids only.
const at = new Date('2026-12-11T09:00:00.000Z');
const fake = vi.hoisted(() => ({ list: vi.fn(), ranking: vi.fn(), statuses: vi.fn() }));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listCvStatuses: async () => fake.statuses() ?? [] }),
}));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRanking: fake.ranking }) }));
vi.mock('@/server/jobs', () => ({
  getApprovedRubricReads: () => ({ approvedRubric: async () => null }),
  getJobs: () => ({ getJobHeader: async () => ({ job: { title: 'Senior AI Engineer' } }) }),
}));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: async () => null }) }));
const packs = vi.hoisted(() => vi.fn());
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({ listPacks: packs, getPack: async () => null, listShares: async () => [] }),
}));
vi.mock('@/server/people', () => ({ survivorsOf: async () => new Map([['merged-away', 'p1']]) }));
const said = vi.hoisted(() => ({ recommendations: {} as Record<string, string>, completed: [] as object[] }));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    submittedRecommendations: async () => said.recommendations,
    listInterviews: async () => said.completed,
  }),
}));
vi.mock('@/server/notifications', () => ({ outboundOn: () => false }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (work: (ctx: object) => unknown) => ({ value: await work({}) }),
  workspaceTimeZone: async () => 'Asia/Dubai',
  clientName: async () => null,
  getWorkspaces: () => ({
    authorize: async () => undefined,
    getSettings: async () => ({ clientShareLinkDays: 7 }),
    getWorkspace: async () => null,
  }),
}));

const applicant = (n: number, displayName: string, stage: string) => ({
  applicationId: `a${n}`,
  personId: `p${n}`,
  displayName,
  stage,
  receivedAt: at,
  source: 'email',
  cvReceived: true,
});
const ranked = (n: number, rank: number): RankingRow => ({
  candidateId: `p${n}`,
  rank,
  notYetScored: false,
  backedScore: 60,
  upperBound: 80,
  verifiedScore: null,
  skills: [],
  meetsNeed: 3,
  competencyCount: 6,
  confidence: 'High',
  missingCritical: [],
  gaps: [],
  cited: null,
  band: null,
  assessedAt: at,
});

describe('shortlistIn', () => {
  // SAFETY: mutation check: dropped the `stage !== 'removed'` filter in shortlistIn -> this test failed (Arjun was offered)
  it('never offers or sends someone removed from the job', async () => {
    fake.list.mockResolvedValue([applicant(1, 'Sara Al Qahtani', 'assessing'), applicant(2, 'Arjun Menon', 'removed')]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(2, 1), ranked(1, 2)] });
    const { rows } = await shortlistIn({} as never, 'job');
    expect(rows.map((r) => r.name)).toEqual(['Sara Al Qahtani']);
  });

  // AIV-P1-801, R30
  it('gives each person what their interviewers recommended, by round, and an interview of another job to nobody', async () => {
    fake.list.mockResolvedValue([applicant(1, 'Daniel Novak', 'interview')]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(1, 1)] });
    said.recommendations = { i2: 'not_recommended', i1: 'shortlist' };
    said.completed = [
      // Held before they were merged into p1: an interview keeps its record.
      { id: 'i2', candidateId: 'merged-away', round: 2, roundName: null },
      { id: 'i1', candidateId: 'p1', round: 1, roundName: null },
      { id: 'elsewhere', candidateId: 'p1', round: 1, roundName: null },
    ];
    const { rows } = await shortlistIn({} as never, 'job');
    said.recommendations = {};
    expect(rows[0]?.interviewers.map((i) => [i.round, i.recommendation])).toEqual([
      [1, 'shortlist'],
      [2, 'not_recommended'],
    ]);
  });

  // AIV-P1-471: "3 not assessed yet": on the job with no result. A scored row, a row assessed with nothing to score and
  // someone removed from the job are not counted.
  it('counts the people on the job not assessed yet', async () => {
    fake.list.mockResolvedValue([
      applicant(1, 'Sara Al Qahtani', 'assessing'),
      applicant(2, 'Daniel Novak', 'assessing'),
      applicant(3, 'Huda Al Mansoori', 'new'),
      applicant(4, 'Arjun Menon', 'removed'),
    ]);
    const nothing = { ...ranked(2, 2), notYetScored: true, backedScore: 0, upperBound: 0 };
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(1, 1), nothing] });
    expect(await shortlistIn({} as never, 'job')).toMatchObject({ applicants: 4, notAssessed: 1 });
    // AIV-P1-776: on a CV that could not be read, the empty result is not an assessment.
    fake.statuses.mockReturnValueOnce([
      { candidateId: 'p2', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null },
    ]);
    expect(await shortlistIn({} as never, 'job')).toMatchObject({ notAssessed: 2 });
  });
});

describe('loadSendShortlist', () => {
  // SAFETY: mutation check: counted every interviewed person as still to add -> this test failed (2, not 1)
  it('splits the interviewed into those still to add to a pack and those in one (AIV-P1-689)', async () => {
    fake.list.mockResolvedValue([
      applicant(1, 'Sara Al Qahtani', 'interview'),
      applicant(2, 'Arjun Menon', 'interview'),
    ]);
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: 'v1', rows: [ranked(1, 1), ranked(2, 2)] });
    packs.mockResolvedValue([{ id: 'k1', name: 'Pack', status: 'open', candidateIds: ['p1'] }]);
    expect(await loadSendShortlist('0190d4a2-0000-7000-8000-000000000003')).toMatchObject({
      interviewed: 1,
      inPack: 1,
    });
  });
});
