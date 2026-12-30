import type { JobRanking } from '@credalent/assessment';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assessedRankings } from './assessed.ts';

// AIV-P1-776: who counts as assessed, by role, with the evidence module faked. Synthetic ids only.
const fake = vi.hoisted(() => ({ forJobs: vi.fn(), one: vi.fn() }));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listCvStatusesForJobs: fake.forJobs, listCvStatuses: fake.one }),
}));

const ranking = (...rows: [string, boolean][]) =>
  ({
    status: 'ranked',
    rows: rows.map(([candidateId, notYetScored]) => ({ candidateId, notYetScored })),
  }) as unknown as JobRanking;
const unread = { candidateId: 'karim', cv: { sourceId: 's', fileId: 'f', status: 'unreadable' }, mappingFailed: null };
const rankings = { qa: ranking(['sara', false], ['karim', true]), ai: ranking(['omar', false]) };
const as = (role: string) => ({ role }) as unknown as WorkspaceContext;
const ids = async (role: string) =>
  [...(await assessedRankings(as(role), rankings))].map(([job, rows]) => [job, rows.map((r) => r.candidateId)]);

beforeEach(() => {
  vi.resetAllMocks();
  fake.forJobs.mockResolvedValue(new Map([['qa', [unread]]]));
  fake.one.mockResolvedValue([unread]);
});

describe('assessedRankings', () => {
  it('reads a recruiter’s empty results for every job at once', async () => {
    expect(await ids('recruiter')).toEqual([
      ['qa', ['sara']],
      ['ai', ['omar']],
    ]);
    expect(fake.forJobs.mock.calls).toEqual([[as('recruiter'), new Map([['qa', ['karim']]])]]);
    expect(fake.one).not.toHaveBeenCalled();
  });

  it('reads a hiring owner’s through the per-job check, only for jobs with empty results', async () => {
    expect(await ids('hiring_owner')).toEqual([
      ['qa', ['sara']],
      ['ai', ['omar']],
    ]);
    expect(fake.one.mock.calls).toEqual([[as('hiring_owner'), 'qa', ['karim']]]);
    expect(fake.forJobs).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: caught the refusal and counted the rows anyway -> this test failed (resolved)
  it('gives a hiring owner nothing from a job they are not granted', async () => {
    fake.one.mockRejectedValue(new ForbiddenError());
    await expect(ids('hiring_owner')).rejects.toThrow(ForbiddenError);
  });

  it('reads nothing for an interviewer', async () => {
    expect(await ids('interviewer')).toEqual([
      ['qa', ['sara', 'karim']],
      ['ai', ['omar']],
    ]);
    expect(fake.one).not.toHaveBeenCalled();
    expect(fake.forJobs).not.toHaveBeenCalled();
  });
});
