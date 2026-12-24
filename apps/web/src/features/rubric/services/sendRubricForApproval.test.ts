import { JobError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendRubricForApproval } from './sendRubricForApproval.ts';

// AIV-P1-302: a refused send for approval goes to the 403 page. The jobs module is replaced; its rules and the email are
// tests/integration rubric-approval.test.ts.
const inActiveWorkspace = vi.hoisted(() => vi.fn());
vi.mock('@/server/jobs', () => ({ getJobs: vi.fn() }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace }));
vi.mock('./rubricEmails.ts', () => ({ queueApprovalRequest: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const VERSION = '0190d4a2-0000-7000-8000-000000003020';

beforeEach(() => vi.resetAllMocks());

describe('the "Send scoring guide for approval" action', () => {
  // SAFETY: mutation check: deleted refusedToNoAccess(error) -> this test failed (the 403 digest was rethrown)
  // SAFETY: mutation check: removed the not_found redirect -> the hidden-job case failed
  it.each([
    [
      'the 403 inActiveWorkspace raised',
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    ],
    ['a job hidden from the member', new JobError('not_found')],
  ])('%s redirects to the 403 page', async (_, error) => {
    inActiveWorkspace.mockRejectedValueOnce(error);
    await expect(sendRubricForApproval(VERSION)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it('no active workspace redirects to the 403 page', async () => {
    inActiveWorkspace.mockResolvedValueOnce(null);
    await expect(sendRubricForApproval(VERSION)).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it('any other failure is said in the panel, and a send says whether it emailed', async () => {
    inActiveWorkspace.mockRejectedValueOnce(new Error('connection lost'));
    expect(await sendRubricForApproval(VERSION)).toEqual({ ok: false });
    inActiveWorkspace.mockResolvedValueOnce({ value: true });
    expect(await sendRubricForApproval(VERSION)).toEqual({ ok: true, emailed: true });
  });
});
