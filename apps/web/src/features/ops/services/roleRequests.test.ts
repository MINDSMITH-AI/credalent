import { beforeEach, describe, expect, it, vi } from 'vitest';
import { declineRoleRequest, markRoleRequestHandled } from './roleRequests.ts';

// AIV-P5-016: the role request server actions, called directly. Synthetic opaque ids.
const id = '0190d4a2-0000-7000-8000-0000000005c1';
const operator = vi.fn<(action: string) => Promise<{ userId: string }>>();
const requests = { markHandled: vi.fn(), decline: vi.fn() };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  handleRoleRequest: (...args: unknown[]) => requests.markHandled(...args),
  refuseRoleRequest: (...args: unknown[]) => requests.decline(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'operator' });
});

describe('role request server actions', () => {
  it('passes the id and the trimmed note on', async () => {
    await markRoleRequestHandled({ id });
    expect(requests.markHandled).toHaveBeenCalledWith(id);
    await declineRoleRequest({ id, note: '  Not a role family we judge  ' });
    expect(requests.decline).toHaveBeenCalledWith(id, 'Not a role family we judge');
    expect(operator).toHaveBeenCalledWith('role_requests.answer');
  });

  it('refuses a short note and an id that is not a uuid', async () => {
    await expect(declineRoleRequest({ id, note: '   short   ' })).rejects.toThrow();
    await expect(markRoleRequestHandled({ id: 'x' })).rejects.toThrow();
    expect(requests.decline).not.toHaveBeenCalled();
    expect(requests.markHandled).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from both actions -> this test failed
  it('Scenario: Non-operators are refused: a direct call is a 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(markRoleRequestHandled({ id })).rejects.toThrow('403');
    await expect(declineRoleRequest({ id, note: 'Not a role family we judge' })).rejects.toThrow('403');
    expect(requests.markHandled).not.toHaveBeenCalled();
    expect(requests.decline).not.toHaveBeenCalled();
  });
});
