import { describe, expect, it, vi } from 'vitest';
import { loadJobFacts } from './jobFacts.ts';

// AIV-P1-776: the header's and the Jobs list's "assessed", with the module contracts faked. Synthetic ids only.
const fake = vi.hoisted(() => ({ statuses: vi.fn(), one: vi.fn() }));
const rankRow = (candidateId: string, notYetScored: boolean) => ({ candidateId, notYetScored, skills: [] });
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    listApplicantRankings: async (_ctx: unknown, ids: string[]) =>
      // Only the jobs asked for that the member may see are returned.
      ids.includes('qa')
        ? { qa: { status: 'ranked', rows: [rankRow('sara', false), rankRow('karim', true), rankRow('gone', false)] } }
        : {},
  }),
}));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listWorkspacePacks: async () => [] }) }));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listCvStatusesForJobs: fake.statuses, listCvStatuses: fake.one }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    // AIV-P1-782: someone removed from the job keeps their result and is in no count.
    peopleOnJobs: async () => new Map([['qa', new Set(['sara', 'karim'])]]),
  }),
}));
vi.mock('@/server/interviews', () => ({ getInterviews: () => ({ listInterviews: async () => [] }) }));

describe('loadJobFacts', () => {
  // AIV-P1-776
  it('gives a hiring owner nothing from a job they are not granted', async () => {
    const ctx = { userId: 'u1', workspaceId: 'w1', role: 'hiring_owner' as const, tx: {} };
    await expect(loadJobFacts(ctx as unknown as Parameters<typeof loadJobFacts>[0], ['ungranted'])).rejects.toThrow();
    expect(fake.one).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the `peopleOnJobs` filter -> this test failed (2 assessed)
  it('leaves an empty result on an unreadable CV, and anyone removed, out of "assessed", with one read for the empty results only', async () => {
    fake.statuses.mockResolvedValue(
      new Map([
        [
          'qa',
          [{ candidateId: 'karim', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null }],
        ],
      ]),
    );
    const ctx = { userId: 'u1', workspaceId: 'w1', role: 'recruiter' as const, tx: {} };
    const facts = await loadJobFacts(ctx as unknown as Parameters<typeof loadJobFacts>[0], ['qa']);
    expect(facts.get('qa')).toMatchObject({ assessed: 1, imported: 2 });
    expect(fake.statuses).toHaveBeenCalledTimes(1);
    expect(fake.statuses.mock.calls[0]?.[1]).toEqual(new Map([['qa', ['karim']]]));
  });
});
