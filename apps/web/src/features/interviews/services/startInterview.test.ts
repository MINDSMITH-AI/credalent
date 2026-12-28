import { InterviewError } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeOrigin } from '../domain/origin.ts';
import { startInterview } from './startInterview.ts';

// AIV-P1-165 §12: "Start interview". The interviews module is replaced; its roles, job scope and status moves are
// proven against PostgreSQL in tests/integration/src/interviews.test.ts.
const INTERVIEW = '0190d4a2-0000-7000-8000-0000000000e1';
const ctx = {};
const interviews = vi.hoisted(() => ({ startInterview: vi.fn() }));
vi.mock('@/server/interviews', () => ({ getInterviews: () => interviews }));
vi.mock('@/server/workspace', () => ({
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
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => vi.clearAllMocks());

describe('the "Start interview" action', () => {
  it('starts the interview and opens its scorecard', async () => {
    await expect(startInterview(INTERVIEW)).rejects.toThrow(`NEXT_REDIRECT;/app/interviews/${INTERVIEW}`);
    expect(interviews.startInterview).toHaveBeenCalledWith(ctx, INTERVIEW);
  });

  it('keeps a valid origin on the way to the scorecard and drops anything else (AIV-P1-710)', async () => {
    const from = encodeOrigin({ kind: 'job', jobId: INTERVIEW, tab: 'upcoming' });
    await expect(startInterview(INTERVIEW, from)).rejects.toThrow(
      new Error(`NEXT_REDIRECT;/app/interviews/${INTERVIEW}?from=${from}`),
    );
    await expect(startInterview(INTERVIEW, 'https://evil.example')).rejects.toThrow(
      new Error(`NEXT_REDIRECT;/app/interviews/${INTERVIEW}`),
    );
  });

  it('an interview already started still opens its scorecard', async () => {
    interviews.startInterview.mockRejectedValueOnce(new InterviewError('status_move'));
    await expect(startInterview(INTERVIEW)).rejects.toThrow(`NEXT_REDIRECT;/app/interviews/${INTERVIEW}`);
  });

  // AIV-P1-301: inActiveWorkspace has already turned a refusal into forbidden(), whose error carries this digest; a
  // rejected transition never shows the 403 page, so the action redirects instead.
  // SAFETY: mutation check: deleted refusedToNoAccess(error) -> this test failed (the 403 digest was rethrown)
  it('a member who may not hold the interview is sent to the 403 page, not its scorecard', async () => {
    interviews.startInterview.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(startInterview(INTERVIEW)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  // SAFETY: mutation check: removed the interview_not_found redirect in startInterview -> this test failed
  it("another workspace's interview, or one hidden from the member, goes to the 403 page (AIV-P1-302)", async () => {
    interviews.startInterview.mockRejectedValueOnce(new InterviewError('interview_not_found'));
    await expect(startInterview(INTERVIEW)).rejects.toThrow('NEXT_REDIRECT;/no-access');
    // A malformed id is not found.
    await expect(startInterview('not-a-uuid')).rejects.toThrow('404');
    expect(interviews.startInterview).toHaveBeenCalledTimes(1);
  });

  it('a failure is not swallowed into an opened scorecard', async () => {
    interviews.startInterview.mockRejectedValueOnce(new Error('connection lost'));
    await expect(startInterview(INTERVIEW)).rejects.toThrow('connection lost');
  });
});
