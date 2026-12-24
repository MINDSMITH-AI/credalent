import { InterviewError } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { planNextRound } from './planNextRound.ts';

// AIV-P2-096: "Plan the next round". The interviews module is replaced; its rules are proven in its own tests and
// against PostgreSQL in tests/integration/src/interviews.test.ts.
const INTERVIEW = '0190d4a2-0000-7000-8000-0000000000e1';
const ctx = {};
const interviews = vi.hoisted(() => ({ planNextRound: vi.fn() }));
vi.mock('@/server/interviews', () => ({ getInterviews: () => interviews }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn(ctx) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => vi.clearAllMocks());

describe('the "Plan the next round" action', () => {
  it('plans it and says so', async () => {
    interviews.planNextRound.mockResolvedValueOnce({ interviewId: 'i2' });
    expect(await planNextRound(INTERVIEW)).toBe('planned');
    expect(interviews.planNextRound).toHaveBeenCalledWith(ctx, INTERVIEW);
  });

  it.each([
    ['next_round_planned', 'next_round_planned'],
    ['round_not_in_plan', 'round_not_in_plan'],
    ['rubric_not_approved', 'rubric_not_approved'],
    ['interviewer_not_on_job', 'refused'],
  ] as const)('a refusal (%s) is said, not swallowed', async (code, outcome) => {
    interviews.planNextRound.mockRejectedValueOnce(new InterviewError(code));
    expect(await planNextRound(INTERVIEW)).toBe(outcome);
  });

  // SAFETY: mutation check: deleted refusedToNoAccess(error) -> this test failed (the 403 digest was rethrown)
  it('a member who may not plan it is sent to the 403 page (AIV-P1-301)', async () => {
    interviews.planNextRound.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(planNextRound(INTERVIEW)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  // SAFETY: mutation check: removed the interview_not_found redirect -> this test failed
  it('another workspace’s interview, or one hidden from the member, goes to the 403 page (AIV-P1-302)', async () => {
    interviews.planNextRound.mockRejectedValueOnce(new InterviewError('interview_not_found'));
    await expect(planNextRound(INTERVIEW)).rejects.toThrow('NEXT_REDIRECT;/no-access');
    // A malformed id is not found.
    await expect(planNextRound('not-an-id')).rejects.toThrow('404');
  });
});
