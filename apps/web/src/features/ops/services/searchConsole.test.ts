import { beforeEach, describe, expect, it, vi } from 'vitest';
import { searchConsole } from './searchConsole.ts';

// AIV-P5-063: the action's policy, and that the term stays out of the log.
const operator = vi.fn(async (_action: string) => ({ userId: 'u1' }));
const reads = vi.fn<(term: string) => Promise<unknown>>();
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  consoleSearch: (term: string) => reads(term),
}));
vi.mock('@credalent/observability', () => ({ log }));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'u1' });
  reads.mockResolvedValue({ workspaces: [], requests: [], support: [], more: false });
});

describe('the console search action (AIV-P5-063)', () => {
  // SAFETY: mutation check: removed `await platformOperator` from the action -> this test failed
  it('anyone who is not an operator gets the refusal and nothing is read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(searchConsole('gulf')).rejects.toThrow('403');
    expect(reads).not.toHaveBeenCalled();
  });

  it('reads for an operator, and never a term longer than the box takes', async () => {
    await searchConsole('gulf');
    expect(reads).toHaveBeenCalledWith('gulf');
    reads.mockClear();
    await expect(searchConsole('a'.repeat(81))).resolves.toEqual({
      workspaces: [],
      requests: [],
      support: [],
      more: false,
    });
    expect(reads).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: added the term to the failure's log fields -> this test failed
  it('a failed read answers null and logs nothing of the term, even when the error holds it', async () => {
    reads.mockRejectedValue(new Error('query failed for Sample Logistics'));
    await expect(searchConsole('Sample Logistics')).resolves.toBeNull();
    expect(log.error).toHaveBeenCalledOnce();
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls, log.error.mock.calls])).not.toContain('Sample');
  });
});
