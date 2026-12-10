import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideListing } from './decideListing.ts';

// AIV-P5-026 (#530): the moderation decision server action, called directly. Synthetic opaque ids.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const ids = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  jobId: '0190d4a2-0000-7000-8000-0000000005b1',
  shown: [{ rule: 'photo' as const }],
};
const operator = vi.fn<() => Promise<{ userId: string }>>();
const decide = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  decideListing: (...args: unknown[]) => decide(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: PIA });
});

describe('decideListing (server action)', () => {
  it('passes "Remove" on with the trimmed message and reason', async () => {
    await decideListing({ ...ids, decision: 'removed', message: ' Please fix it. ', reason: ' A photo. ' });
    expect(decide).toHaveBeenCalledWith({ ...ids, decision: 'removed', message: 'Please fix it.', reason: 'A photo.' });
  });

  it('Scenario: Reason required: a blank reason is refused on the server, nothing changes', async () => {
    await expect(
      decideListing({ ...ids, decision: 'removed', message: 'Please fix it.', reason: ' ' }),
    ).rejects.toThrow();
    expect(decide).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a uuid, and a "No problem" carrying a message', async () => {
    await expect(decideListing({ ...ids, jobId: 'x', decision: 'no_problem' })).rejects.toThrow();
    await expect(
      decideListing({ ...ids, decision: 'no_problem', message: 'm', reason: 'r' } as never),
    ).rejects.toThrow();
    expect(decide).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from decideListing -> this test failed
  it('Scenario: Only operators: a direct call by anyone else is a 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(decideListing({ ...ids, decision: 'no_problem' })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(decide).not.toHaveBeenCalled();
  });
});
