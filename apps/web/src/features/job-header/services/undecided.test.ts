import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadUndecided } from './undecided.ts';

// AIV-P1-785 (F149): who still has no answer when a job closes. The modules are replaced; synthetic ids only.
const JOB = '0190d4a2-0000-7000-8000-0000000000c1';
const fake = vi.hoisted(() => ({
  applicants: [] as { applicationId: string; personId: string; stage: string }[],
  packs: {} as Record<string, { decisions: object[]; hires: object[] }>,
  authorize: vi.fn(async () => undefined),
  forbidden: vi.fn(() => {
    throw new Error('403');
  }),
}));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    listPacks: async () => [
      { id: 'new', status: 'decided' },
      { id: 'old', status: 'decided' },
      { id: 'open', status: 'ready' },
    ],
    // An undecided pack is never read.
    getPack: async (_ctx: object, id: string) => fake.packs[id] ?? Promise.reject(new Error(`read ${id}`)),
  }),
}));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: async () => fake.applicants }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => ({ id: JOB, clientId: null }) }) }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize: fake.authorize }),
  // As the server's: a refusal inside becomes no value, and the action then answers 403.
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => {
    try {
      return { value: await fn({}) };
    } catch {
      return null;
    }
  },
}));
vi.mock('next/navigation', () => ({ forbidden: fake.forbidden, unstable_rethrow: vi.fn() }));

const applicant = (n: number, stage = 'applied') => ({ applicationId: `a${n}`, personId: `c${n}`, stage });
const said = (n: number, decision: string, day: number) => ({
  candidateId: `c${n}`,
  decision,
  decidedAt: new Date(Date.UTC(2026, 11, day)),
});

beforeEach(() => {
  vi.clearAllMocks();
  fake.packs = {
    old: {
      decisions: [
        said(1, 'advance', 1),
        said(2, 'do_not_advance', 1),
        said(3, 'do_not_advance', 1),
        said(5, 'hold', 1),
      ],
      hires: [],
    },
    new: {
      decisions: [said(3, 'hold', 9), said(4, 'advance', 9), said(5, 'do_not_advance', 9)],
      hires: [{ candidateId: 'c4' }],
    },
  };
  fake.applicants = [
    ...[1, 2, 3, 4, 5, 6].map((n) => applicant(n)),
    applicant(7, 'removed'),
    applicant(8, 'withdrawn'),
  ];
});

describe('loadUndecided', () => {
  it('reads each person’s latest decision: an advance, a later Hold and none still wait; a no and a hire do not', async () => {
    // a1 advanced and not hired, a3 held after an earlier no, a6 never decided on. Opaque ids only.
    expect(await loadUndecided(JOB)).toEqual({ applicationIds: ['a1', 'a3', 'a6'] });
  });

  // SAFETY: mutation check: removed the authorize call -> this test failed (the ids came back)
  it('is refused with a 403 for anyone who may not message the candidates', async () => {
    fake.authorize.mockRejectedValueOnce(new Error('refused'));
    await expect(loadUndecided(JOB)).rejects.toThrow('403');
    expect(fake.authorize).toHaveBeenCalledWith({}, 'candidate.message', { jobId: JOB, clientId: null });
  });

  it('answers null to anything but a job id', async () => {
    expect(await loadUndecided('x')).toBeNull();
  });
});
