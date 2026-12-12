import type { RankingRow } from '@credalent/assessment';
import { describe, expect, it, vi } from 'vitest';
import { shortlistIn } from './loadSendShortlist.ts';

// AIV-P1-465: what "Send to Huda" may share is the job's ranking without anyone removed from the job. The rest of the
// send is covered by tests/e2e/src/send-shortlist.spec.ts. Synthetic cast and opaque ids only.
const at = new Date('2026-12-11T09:00:00.000Z');
const fake = vi.hoisted(() => ({ list: vi.fn(), ranking: vi.fn() }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({ listRanking: fake.ranking }) }));
vi.mock('@/server/jobs', () => ({
  getApprovedRubricReads: () => ({ approvedRubric: async () => null }),
  getJobs: () => ({}),
}));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({}) }));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({}) }));
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({}) }));
vi.mock('@/server/notifications', () => ({ outboundOn: () => false }));
vi.mock('@/server/workspace', () => ({}));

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
  });
});
