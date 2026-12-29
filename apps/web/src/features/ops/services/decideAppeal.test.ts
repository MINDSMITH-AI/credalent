import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideAppeal } from './decideAppeal.ts';

// AIV-P5-062 (#1372): the appeal decision server action, called directly. Synthetic opaque ids.
const input = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  jobId: '0190d4a2-0000-7000-8000-0000000005b1',
  decisionId: '0190d4a2-0000-7000-8000-0000000005f1',
  shown: [],
  outcome: 'accepted' as const,
  reason: 'Age limit removed',
};
const operator = vi.fn<() => Promise<{ userId: string }>>();
const decide = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  decideListingAppeal: (...args: unknown[]) => decide(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('decideAppeal (server action)', () => {
  it('passes the outcome on with the trimmed reason, and refuses a blank reason or an unknown key', async () => {
    await decideAppeal({ ...input, reason: ' Age limit removed ' });
    expect(decide).toHaveBeenCalledWith(input);
    decide.mockClear();
    await expect(decideAppeal({ ...input, reason: ' ' })).rejects.toThrow();
    await expect(decideAppeal({ ...input, onlyOperator: true } as never)).rejects.toThrow();
    expect(decide).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from decideAppeal -> this test failed
  it('Scenario: Non-operators cannot decide: a direct call is a 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(decideAppeal(input)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(decide).not.toHaveBeenCalled();
  });
});
