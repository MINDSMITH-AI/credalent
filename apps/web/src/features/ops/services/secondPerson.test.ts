import { ApprovalError } from '@credalent/ops';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  agreeRequestAction,
  previewRequestAction,
  refuseRequestAction,
  withdrawRequestAction,
} from './secondPerson.ts';

// AIV-P2-200: the "Agree" and "Refuse" server actions, called directly. Synthetic opaque ids.
const REQUEST = '0190d4a2-0000-7000-8000-0000000000e1';
const operator = vi.fn(async (_action: string) => ({ userId: 'theo' }));
const agreeRequest = vi.fn(async (_id: string) => {});
const refuseRequest = vi.fn(async (_id: string) => {});
const withdrawRequest = vi.fn(async (_id: string) => {});
const previewRequest = vi.fn(async (_id: string) => ({ changes: [], refused: false }));
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn() } }));
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  agreeRequest: (id: string) => agreeRequest(id),
  refuseRequest: (id: string) => refuseRequest(id),
  withdrawRequest: (id: string) => withdrawRequest(id),
  previewRequest: (id: string) => previewRequest(id),
}));

beforeEach(() => vi.clearAllMocks());

describe('agreeRequestAction and refuseRequestAction (server actions)', () => {
  it('agree applies the request by its id and reads the console again', async () => {
    expect(await agreeRequestAction({ requestId: REQUEST })).toEqual({ ok: true });
    expect(agreeRequest).toHaveBeenCalledWith(REQUEST);
    expect(revalidatePath).toHaveBeenCalledWith('/ops', 'layout');
  });

  it('refuse sends the id on', async () => {
    expect(await refuseRequestAction({ requestId: REQUEST })).toEqual({ ok: true });
    expect(refuseRequest).toHaveBeenCalledWith(REQUEST);
  });

  it('an id that is not one is refused before anything is sent', async () => {
    await expect(agreeRequestAction({ requestId: 'gulf' })).rejects.toThrow();
    expect(agreeRequest).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `forbidden()` for `same_person` and `role_refused` in decide -> this test failed
  it.each(['same_person', 'role_refused'] as const)(
    'Scenario: Never the same person / Only the right roles may agree: %s is a 403',
    async (code) => {
      agreeRequest.mockRejectedValue(new ApprovalError(code));
      await expect(agreeRequestAction({ requestId: REQUEST })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each(['not_usable', 'asker_gone'] as const)(
    'Scenario Outline: a request that cannot be used (%s) answers that nothing changed',
    async (code) => {
      agreeRequest.mockRejectedValue(new ApprovalError(code));
      expect(await agreeRequestAction({ requestId: REQUEST })).toEqual({ ok: false, error: code });
    },
  );

  it('the change itself refusing (the workspace was already suspended) answers "failed", with no detail', async () => {
    agreeRequest.mockRejectedValue(new Error('status_conflict'));
    expect(await agreeRequestAction({ requestId: REQUEST })).toEqual({ ok: false, error: 'failed' });
  });

  it('the preview reads what the request would change; a request that is gone reads as one that cannot be applied', async () => {
    expect(await previewRequestAction({ requestId: REQUEST })).toEqual({ changes: [], refused: false });
    expect(previewRequest).toHaveBeenCalledWith(REQUEST);
    previewRequest.mockRejectedValueOnce(new ApprovalError('not_usable'));
    expect(await previewRequestAction({ requestId: REQUEST })).toEqual({ changes: null, refused: true });
    previewRequest.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(previewRequestAction({ requestId: REQUEST })).rejects.toThrow('403');
  });

  it('a non-operator gets 403 and nothing is sent', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(agreeRequestAction({ requestId: REQUEST })).rejects.toThrow('403');
    await expect(refuseRequestAction({ requestId: REQUEST })).rejects.toThrow('403');
    expect(agreeRequest).not.toHaveBeenCalled();
    expect(refuseRequest).not.toHaveBeenCalled();
  });
});

// AIV-P2-227: "Take back", for the person who asked and nobody else.
describe('withdrawRequestAction (server action)', () => {
  beforeEach(() => {
    operator.mockImplementation(async () => ({ userId: 'pia' }));
    withdrawRequest.mockImplementation(async () => {});
  });

  it('sends the id on and reads the console again', async () => {
    expect(await withdrawRequestAction({ requestId: REQUEST })).toEqual({ ok: true });
    expect(withdrawRequest).toHaveBeenCalledWith(REQUEST);
    expect(revalidatePath).toHaveBeenCalledWith('/ops', 'layout');
  });

  // SAFETY: mutation check: removed `|| error.code === 'not_asker'` from decide -> this test failed (answered { ok: false })
  it('Scenario: Only the person who asked / Other roles are refused: anyone else gets 403', async () => {
    withdrawRequest.mockRejectedValue(new ApprovalError('not_asker'));
    await expect(withdrawRequestAction({ requestId: REQUEST })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('Scenario Outline: a request that is already closed answers that it can no longer be used', async () => {
    withdrawRequest.mockRejectedValue(new ApprovalError('not_usable'));
    expect(await withdrawRequestAction({ requestId: REQUEST })).toEqual({ ok: false, error: 'not_usable' });
  });

  it('Scenario: Taking back fails: a store that cannot write answers "failed"', async () => {
    withdrawRequest.mockRejectedValue(new Error('connection lost'));
    expect(await withdrawRequestAction({ requestId: REQUEST })).toEqual({ ok: false, error: 'failed' });
  });

  it('an id that is not a uuid is refused before anything is sent; a non-operator gets 403', async () => {
    await expect(withdrawRequestAction({ requestId: 'gulf' })).rejects.toThrow();
    operator.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(withdrawRequestAction({ requestId: REQUEST })).rejects.toThrow('403');
    expect(withdrawRequest).not.toHaveBeenCalled();
  });
});
