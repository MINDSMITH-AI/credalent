import { JobError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJobs } from '@/server/jobs';
import { decideRubric } from './decideRubric.ts';

// AIV-P1-560: an approval refused because a required skill left the library says so. The jobs module is replaced; the
// rule is tests/integration rubric-skills.test.ts.
const inActiveWorkspace = vi.hoisted(() => vi.fn());
vi.mock('@/server/jobs', () => ({ getJobs: vi.fn() }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace }));
vi.mock('./rubricEmails.ts', () => ({ queueDecisionEmail: vi.fn() }));
vi.mock('@credalent/observability', () => ({ log: { error: vi.fn() } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ forbidden: vi.fn(), unstable_rethrow: vi.fn() }));

const ID = '0190d4a2-0000-7000-8000-000000003020';
const approve = { jobId: ID, versionId: ID, revision: 0, reason: 'Synthetic: ready.' };

beforeEach(() => vi.resetAllMocks());

describe('the "Approve rubric" action', () => {
  // SAFETY: mutation check: deleted the skill_unknown branch in decideRubric -> this test failed (it said only "failed")
  it('says when a required skill is no longer in the library', async () => {
    inActiveWorkspace.mockRejectedValueOnce(new JobError('skill_unknown'));
    expect(await decideRubric(approve)).toEqual({ error: 'skillUnknown' });
  });

  // AIV-P1-781: the preview's choice reaches the approval, and the evidence it showed is what candidates may read.
  it('passes "Keep this job off the Jobs page" on with the approval', async () => {
    const approveRubric = vi.fn();
    vi.mocked(getJobs).mockReturnValue({ approveRubric } as never);
    inActiveWorkspace.mockImplementation(async (run) => ({ value: await run({}) }));
    expect(await decideRubric({ ...approve, keepOffJobsPage: true })).toEqual({ ok: true });
    expect(approveRubric).toHaveBeenCalledWith(
      {},
      ID,
      'Synthetic: ready.',
      expect.objectContaining({ revision: 0, keepOffJobsPage: true, evidenceShown: true }),
    );
  });

  it('keeps stale and any other failure as they were', async () => {
    inActiveWorkspace.mockRejectedValueOnce(new JobError('stale'));
    expect(await decideRubric(approve)).toEqual({ error: 'stale' });
    inActiveWorkspace.mockRejectedValueOnce(new Error('connection lost'));
    expect(await decideRubric(approve)).toEqual({ error: 'failed' });
  });
});
