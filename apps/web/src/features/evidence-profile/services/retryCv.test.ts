import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { retryCv } from './retryCv.ts';

// AIV-P1-134, AIV-P1-165: "Try again" on a CV. Evidence is replaced; its rules, roles, audit and row-level security are
// proven against PostgreSQL in tests/integration/src/cv-parse.test.ts and evidence-mapping.test.ts.
const SOURCE = '0190d4a2-0000-7000-8000-0000000000c1';
const CANDIDATE = '0190d4a2-0000-7000-8000-0000000000a1';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const ctx = {};
const workspaces = vi.hoisted(() => ({ authorize: vi.fn(), getJob: vi.fn() }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: workspaces.getJob }) }));
const evidence = vi.hoisted(() => ({
  retryCvParse: vi.fn(),
  retryMapping: vi.fn(),
  reassess: vi.fn(),
  rereadCv: vi.fn(),
}));
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: (...args: unknown[]) => featureLock(...args),
}));
vi.mock('@/server/evidenceChecks', () => ({ usesEvidenceCheck: (...args: unknown[]) => usesEvidenceCheck(...args) }));
const featureLock = vi.fn(async (..._args: unknown[]): Promise<object | null> => null);
const usesEvidenceCheck = vi.fn(async (..._args: unknown[]) => true);
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
const intake = vi.hoisted(() => ({ release: vi.fn(async () => ({ released: 0 })) }));
vi.mock('@/server/intake', () => ({ getIntake: () => intake }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize: workspaces.authorize }),
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn(ctx) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  workspaces.getJob.mockImplementation(async (_c: unknown, id: string) => ({ id, clientId: null }));
});

describe('the CV "Try again" action', () => {
  it('a failed CV is read again by its source id, from the job it is asked on', async () => {
    expect(await retryCv({ kind: 'cv', sourceId: SOURCE, jobId: JOB })).toEqual({ ok: true });
    expect(evidence.retryCvParse).toHaveBeenCalledWith(ctx, SOURCE, JOB);
    // AIV-P2-160: reading a CV again is the light read, so it releases nobody.
    expect(intake.release).not.toHaveBeenCalled();
    expect(evidence.retryMapping).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: logged the whole input (`...target`) -> this test failed (kind in the log)
  it('logs the opaque source id and the outcome only (AIV-P1-134: carries no personal data)', async () => {
    const info = vi.spyOn(log, 'info');
    try {
      await retryCv({ kind: 'cv', sourceId: SOURCE, jobId: JOB });
      expect(info.mock.calls).toEqual([
        [{ area: 'candidates', code: 'cv', sourceId: SOURCE, jobId: JOB }, 'cv retry queued'],
      ]);
    } finally {
      info.mockRestore();
    }
  });

  it("a failed assessment re-runs that candidate's for that job only", async () => {
    expect(await retryCv({ kind: 'mapping', candidateId: CANDIDATE, jobId: JOB })).toEqual({ ok: true });
    expect(evidence.retryMapping).toHaveBeenCalledWith(ctx, CANDIDATE, JOB);
  });

  it('a held person is released, which queues the work itself: no failure to clear (AIV-P2-160)', async () => {
    intake.release.mockResolvedValueOnce({ released: 1 });
    expect(await retryCv({ kind: 'mapping', candidateId: CANDIDATE, jobId: JOB })).toEqual({ ok: true });
    expect(evidence.retryMapping).not.toHaveBeenCalled();
  });

  it('"Re-assess" on a scored row re-runs that candidate\'s assessment for that job only', async () => {
    expect(await retryCv({ kind: 'reassess', candidateId: CANDIDATE, jobId: JOB })).toEqual({ ok: true });
    expect(evidence.reassess).toHaveBeenCalledWith(ctx, CANDIDATE, JOB);
    expect(intake.release).toHaveBeenCalledWith(ctx, [{ candidateId: CANDIDATE, jobId: JOB }]);
    expect(evidence.retryMapping).not.toHaveBeenCalled();
  });

  it('"Re-read CV and links" asks evidence for that candidate and job only, and releases nobody (AIV-P1-703)', async () => {
    expect(await retryCv({ kind: 'reread', candidateId: CANDIDATE, jobId: JOB })).toEqual({ ok: true });
    expect(evidence.rereadCv).toHaveBeenCalledWith(ctx, CANDIDATE, JOB);
    expect(intake.release).not.toHaveBeenCalled();
  });

  it.each([
    { kind: 'reassess', candidateId: CANDIDATE },
    { kind: 'cv', sourceId: 'not-a-uuid', jobId: JOB },
    { kind: 'cv', sourceId: SOURCE },
    { kind: 'cv', sourceId: SOURCE, jobId: JOB, fileName: 'cv.pdf' },
    { kind: 'mapping', candidateId: CANDIDATE },
    { kind: 'anything', sourceId: SOURCE },
  ])('an input that is not opaque ids of one target is refused before anything runs (%#)', async (input) => {
    expect(await retryCv(input)).toEqual({ ok: false, error: 'invalid' });
    expect(evidence.retryCvParse).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped `if (error instanceof ForbiddenError) forbidden()` -> this test failed ('failed')
  it('a hiring owner or interviewer, whom evidence refuses, gets the 403 page', async () => {
    evidence.retryCvParse.mockRejectedValueOnce(new ForbiddenError());
    await expect(retryCv({ kind: 'cv', sourceId: SOURCE, jobId: JOB })).rejects.toThrow('403');
  });

  it("another workspace's CV is not found", async () => {
    evidence.retryCvParse.mockRejectedValueOnce(new EvidenceError('cv_not_found'));
    await expect(retryCv({ kind: 'cv', sourceId: SOURCE, jobId: JOB })).rejects.toThrow('404');
  });

  it('a CV that is not failed (a second retry included) is refused, with nothing changed', async () => {
    evidence.retryCvParse.mockRejectedValueOnce(new EvidenceError('not_retryable'));
    expect(await retryCv({ kind: 'cv', sourceId: SOURCE, jobId: JOB })).toEqual({ ok: false, error: 'refused' });
  });
});

const reassess = () => retryCv({ kind: 'reassess', candidateId: CANDIDATE, jobId: JOB });

describe('at the evidence check quota (AIV-P5-043)', () => {
  const lock = { error: 'quota_reached', feature: 'evidence.checks' };
  it('a first check is refused with the reason and the key, and nothing is queued', async () => {
    featureLock.mockResolvedValueOnce(lock);
    expect(await reassess()).toEqual({ ok: false, ...lock });
    expect(intake.release).not.toHaveBeenCalled();
  });

  it('a re-run of an application already counted is not refused', async () => {
    featureLock.mockResolvedValueOnce(lock);
    usesEvidenceCheck.mockResolvedValueOnce(false);
    await reassess();
    expect(usesEvidenceCheck).toHaveBeenCalledWith(ctx, CANDIDATE, JOB);
    expect(intake.release).toHaveBeenCalled();
  });
});

// AIV-P2-219 (ADR-029 point 11): the policy refuses a bare `candidate.create` for a recruiter in a group.
describe('for a recruiter in a group', () => {
  const grouped = ctx as { reach?: object };
  const targets = [
    { kind: 'mapping', candidateId: CANDIDATE, jobId: JOB },
    { kind: 'reassess', candidateId: CANDIDATE, jobId: JOB },
  ] as const;
  beforeEach(() => {
    grouped.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    return () => {
      delete grouped.reach;
    };
  });

  // SAFETY: mutation check: authorised with no job again -> this test failed (called with the action alone)
  it.each(targets)('"$kind" names the job to the policy on her own job', async (target) => {
    expect(await retryCv(target)).toEqual({ ok: true });
    expect(workspaces.authorize).toHaveBeenCalledWith(ctx, 'candidate.create', { jobId: JOB, clientId: null });
  });

  it.each(targets)('"$kind" on a job outside her reach is the 403 page, and nothing is queued', async (target) => {
    // Row-level security hides the job from her.
    workspaces.getJob.mockResolvedValue(null);
    await expect(retryCv(target)).rejects.toThrow('403');
    expect(intake.release).not.toHaveBeenCalled();
    expect(evidence.retryMapping).not.toHaveBeenCalled();
    expect(evidence.reassess).not.toHaveBeenCalled();
  });
});
