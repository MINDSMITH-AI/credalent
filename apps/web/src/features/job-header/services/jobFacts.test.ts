import { describe, expect, it, vi } from 'vitest';
import { loadJobFacts } from './jobFacts.ts';

// AIV-P1-776: the header's and the Jobs list's "assessed", with the module contracts faked. Synthetic ids only.
const fake = vi.hoisted(() => ({
  statuses: vi.fn(),
  one: vi.fn(),
  packs: vi.fn(async (): Promise<unknown[]> => []),
  hires: vi.fn(async () => new Map<string, string>()),
  applied: vi.fn(),
}));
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
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({ listWorkspacePacks: fake.packs, listHiresForJobs: fake.hires }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({ listCvStatusesForJobs: fake.statuses, listCvStatuses: fake.one }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    // AIV-P1-782: someone removed from the job keeps their result and is in no count.
    peopleOnJobs: async () => new Map([['qa', new Set(['sara', 'karim'])]]),
    listApplicationsForJobs: fake.applied,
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

  // AIV-P1-799 (R4). mutation check: `decided` from the packs alone, as it was -> the first row failed
  it.each([
    [
      'someone is still undecided',
      [
        ['sara', 'not_advanced'],
        ['karim', 'assessing'],
      ],
      false,
    ],
    [
      'someone on hold keeps their stage',
      [
        ['sara', 'round2_shortlist'],
        ['karim', 'interview'],
      ],
      false,
    ],
    [
      'everyone past the Inbox is decided',
      [
        ['sara', 'not_advanced'],
        ['karim', 'round2_shortlist'],
      ],
      true,
    ],
    [
      'the one left is the person hired',
      [
        ['sara', 'not_advanced'],
        ['hired', 'interview'],
      ],
      true,
    ],
  ] as const)('the decision when every pack is decided and %s', async (_case, people, decided) => {
    fake.statuses.mockResolvedValue(new Map());
    fake.packs.mockResolvedValue([{ jobId: 'qa', status: 'decided', hired: 1 }]);
    fake.hires.mockResolvedValue(new Map([['qa', 'hired']]));
    fake.applied.mockResolvedValue(new Map([['qa', people.map(([personId, stage]) => ({ personId, stage }))]]));
    const ctx = { userId: 'u1', workspaceId: 'w1', role: 'recruiter' as const, tx: {} };
    const facts = await loadJobFacts(ctx as unknown as Parameters<typeof loadJobFacts>[0], ['qa']);
    expect(facts.get('qa')?.decided).toBe(decided);
  });
});
