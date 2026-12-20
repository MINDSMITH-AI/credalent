import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assessFully } from './assessFully.ts';

// AIV-P1-333, AIV-P2-161: "Assess fully". Evidence is replaced; the per-person role and job checks, the audit and the
// all-or-nothing refusal are proven on PostgreSQL in tests/integration/src/evidence-mapping.test.ts.
const OMAR = '0190d4a2-0000-7000-8000-0000000000a1';
const HUDA = '0190d4a2-0000-7000-8000-0000000000a2';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const ctx = {};
const evidence = vi.hoisted(() => ({ runFirstPass: vi.fn() }));
const assessment = vi.hoisted(() => ({
  listFirstPasses: vi.fn(async (): Promise<unknown> => ({ status: 'ready', firstPasses: [] })),
}));
const intake = vi.hoisted(() => ({
  listApplicationsOfPeople: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  release: vi.fn(),
  moveFromInbox: vi.fn(),
  listApplicationsForJob: vi.fn(async (): Promise<unknown[]> => []),
}));
const jobs = vi.hoisted(() => ({ getJob: vi.fn(async (): Promise<unknown> => ({ stage: 'active' })) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => jobs }));
vi.mock('@/server/intake', () => ({ getIntake: () => intake }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => assessment }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn(ctx) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  assessment.listFirstPasses.mockResolvedValue({ status: 'ready', firstPasses: [] });
  intake.listApplicationsOfPeople.mockResolvedValue([]);
});

const targets = [
  { candidateId: OMAR, jobId: JOB },
  { candidateId: HUDA, jobId: JOB },
];

describe('the "Assess fully" action', () => {
  it('passes the confirmed people and jobs to evidence unchanged, and logs the count only', async () => {
    const info = vi.spyOn(log, 'info');
    try {
      expect(await assessFully({ targets })).toEqual({ ok: true });
      expect(intake.release).not.toHaveBeenCalled();
      expect(evidence.runFirstPass).toHaveBeenCalledExactlyOnceWith(ctx, targets);
      expect(info.mock.calls).toEqual([
        [{ area: 'candidates', 'credalent.intake.applications': 2 }, 'assessment queued'],
      ]);
    } finally {
      info.mockRestore();
    }
  });

  it('moves someone still in the Inbox to full assessment; anyone past it is only released', async () => {
    intake.listApplicationsForJob.mockResolvedValueOnce([
      { applicationId: 'omar-app', personId: OMAR, stage: 'new' },
      { applicationId: 'huda-app', personId: HUDA, stage: 'in_pool' },
    ]);
    expect(await assessFully({ targets })).toEqual({ ok: true });
    expect(intake.moveFromInbox).toHaveBeenCalledExactlyOnceWith(ctx, {
      applicationIds: ['omar-app'],
      to: 'assessing',
    });
  });

  it('queues a held person once: released, and never asked of evidence too', async () => {
    intake.listApplicationsForJob.mockResolvedValueOnce([
      { applicationId: 'omar-app', personId: OMAR, stage: 'new', held: true },
      { applicationId: 'huda-app', personId: HUDA, stage: 'assessing' },
    ]);
    expect(await assessFully({ targets })).toEqual({ ok: true });
    expect(intake.release).toHaveBeenCalledExactlyOnceWith(ctx, [{ candidateId: OMAR, jobId: JOB }]);
    expect(evidence.runFirstPass).toHaveBeenCalledExactlyOnceWith(ctx, [{ candidateId: HUDA, jobId: JOB }]);
  });

  it('a job closed since the preview is refused, and nothing runs', async () => {
    jobs.getJob.mockResolvedValueOnce({ stage: 'closed' });
    expect(await assessFully({ targets })).toEqual({ ok: false, error: 'refused' });
    expect(intake.release).not.toHaveBeenCalled();
    expect(intake.moveFromInbox).not.toHaveBeenCalled();
    expect(evidence.runFirstPass).not.toHaveBeenCalled();
  });

  // AIV-P1-496: confirming twice, or confirming after the first pass was stored, queues and audits nothing again.
  // SAFETY: mutation check: queued every target, stored first passes included -> this test failed (evidence ran twice)
  it('leaves out a person whose first pass is stored since the preview, and runs nothing when none is left', async () => {
    assessment.listFirstPasses.mockResolvedValue({ status: 'ready', firstPasses: [{ candidateId: OMAR }] });
    expect(await assessFully({ targets })).toEqual({ ok: true });
    expect(evidence.runFirstPass).toHaveBeenCalledExactlyOnceWith(ctx, [{ candidateId: HUDA, jobId: JOB }]);
    evidence.runFirstPass.mockClear();
    assessment.listFirstPasses.mockResolvedValue({
      status: 'ready',
      firstPasses: [{ candidateId: OMAR }, { candidateId: HUDA }],
    });
    expect(await assessFully({ targets })).toEqual({ ok: true });
    expect(evidence.runFirstPass).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the offJob refusal -> this test failed (evidence was asked to assess Huda)
  it.each(['removed', 'withdrawn'] as const)(
    'refuses a person %s since the preview, and runs nothing for anyone',
    async (stage) => {
      intake.listApplicationsOfPeople.mockResolvedValue([
        { personId: HUDA, jobId: JOB, stage },
        { personId: OMAR, jobId: JOB, stage: 'new' },
      ]);
      expect(await assessFully({ targets })).toEqual({ ok: false, error: 'refused' });
      expect(evidence.runFirstPass).not.toHaveBeenCalled();
    },
  );

  // SAFETY: mutation check: read the first passes before the applications -> this test failed (a job-scoped role got ok)
  it('a job-scoped role gets the 403 page even when every target is already done', async () => {
    intake.listApplicationsOfPeople.mockRejectedValueOnce(new ForbiddenError());
    assessment.listFirstPasses.mockResolvedValue({
      status: 'ready',
      firstPasses: [{ candidateId: OMAR }, { candidateId: HUDA }],
    });
    await expect(assessFully({ targets })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(evidence.runFirstPass).not.toHaveBeenCalled();
  });

  it('a hiring owner without the job is refused by the first-pass read, so nothing runs', async () => {
    assessment.listFirstPasses.mockRejectedValueOnce(new ForbiddenError());
    await expect(assessFully({ targets })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(evidence.runFirstPass).not.toHaveBeenCalled();
  });

  it.each([
    { targets: [] },
    { targets: [{ candidateId: OMAR }] },
    { targets: [{ candidateId: 'not-a-uuid', jobId: JOB }] },
    { targets: [...targets, targets[0]] },
    { targets, name: 'Omar Haddad' },
  ])('an input that is not opaque ids, each person once, is refused before anything runs (%#)', async (input) => {
    expect(await assessFully(input)).toEqual({ ok: false, error: 'invalid' });
    expect(evidence.runFirstPass).not.toHaveBeenCalled();
  });

  it('a person no longer on the job is refused, and nothing runs', async () => {
    evidence.runFirstPass.mockRejectedValueOnce(new EvidenceError('not_found'));
    expect(await assessFully({ targets })).toEqual({ ok: false, error: 'refused' });
  });

  it('a hiring owner or interviewer gets the 403 page', async () => {
    evidence.runFirstPass.mockRejectedValueOnce(new ForbiddenError());
    await expect(assessFully({ targets })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('any other failure says it could not start, logging the error name only', async () => {
    const error = vi.spyOn(log, 'error');
    try {
      evidence.runFirstPass.mockRejectedValueOnce(new TypeError('Omar Haddad'));
      expect(await assessFully({ targets })).toEqual({ ok: false, error: 'failed' });
      expect(error.mock.calls).toEqual([[{ area: 'candidates', 'error.type': 'TypeError' }, 'assess failed']]);
    } finally {
      error.mockRestore();
    }
  });
});
