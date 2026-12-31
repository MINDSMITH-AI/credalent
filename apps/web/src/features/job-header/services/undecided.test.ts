import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadUndecided } from './undecided.ts';

// AIV-P1-785 (F149): who still has no answer when a job closes. The modules are replaced; synthetic ids only.
const JOB = '0190d4a2-0000-7000-8000-0000000000c1';
const fake = vi.hoisted(() => ({
  applicants: [] as { applicationId: string; personId: string; stage: string }[],
  decisions: [] as { candidateId: string; decision: string }[],
  authorize: vi.fn(async () => undefined),
  forbidden: vi.fn(() => {
    throw new Error('403');
  }),
}));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    listPacks: async () => [
      { id: 'p1', status: 'decided' },
      { id: 'p2', status: 'ready' },
    ],
    // An undecided pack has no decisions to read.
    getPack: async (_ctx: object, id: string) => (id === 'p1' ? { decisions: fake.decisions } : null),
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
beforeEach(() => {
  vi.clearAllMocks();
  fake.decisions = [
    { candidateId: 'c1', decision: 'advance' },
    { candidateId: 'c2', decision: 'do_not_advance' },
    { candidateId: 'c3', decision: 'hold' },
  ];
  fake.applicants = [
    ...[1, 2, 3, 4].map((n) => applicant(n)),
    applicant(5, 'removed'),
    applicant(6, 'withdrawn'),
    applicant(7, 'not_advanced'),
  ];
});

describe('loadUndecided', () => {
  it('counts a Hold and everyone never decided on, not the decided, removed or withdrawn; opaque ids only', async () => {
    expect(await loadUndecided(JOB)).toEqual({ applicationIds: ['a3', 'a4'] });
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
