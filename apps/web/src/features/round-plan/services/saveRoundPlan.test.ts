import { InterviewError } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRoundPlan } from './saveRoundPlan.ts';

// AIV-P1-301: a refused member saving a round plan from a transition is sent to the 403 page. The interviews module is
// replaced; its rules are proven in tests/integration/src/interviews.test.ts.
const interviews = vi.hoisted(() => ({ saveRoundPlan: vi.fn() }));
const inActiveWorkspace = vi.hoisted(() => vi.fn());
vi.mock('@/server/interviews', () => ({ getInterviews: () => interviews }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const JOB = '0190d4a2-0000-7000-8000-0000000000e1';
const ROUNDS = [{ name: 'Technical interview', format: 'video_call', competencyIds: null }];

beforeEach(() => vi.clearAllMocks());

describe('the "Save round plan" action', () => {
  // SAFETY: mutation check: deleted refusedToNoAccess(error) -> this test failed (the 403 digest was rethrown)
  it('a member who may not save it is sent to the 403 page', async () => {
    inActiveWorkspace.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(saveRoundPlan(JOB, ROUNDS)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  // SAFETY: mutation check: removed the job_not_found redirect -> this test failed
  it('a job hidden from the member, or no active workspace, goes to the 403 page (AIV-P1-302)', async () => {
    inActiveWorkspace.mockRejectedValueOnce(new InterviewError('job_not_found'));
    await expect(saveRoundPlan(JOB, ROUNDS)).rejects.toThrow('NEXT_REDIRECT;/no-access');
    inActiveWorkspace.mockResolvedValueOnce(null);
    await expect(saveRoundPlan(JOB, ROUNDS)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it('saves for a member who may', async () => {
    inActiveWorkspace.mockResolvedValueOnce({ value: undefined });
    expect(await saveRoundPlan(JOB, ROUNDS)).toBe('saved');
  });
});
