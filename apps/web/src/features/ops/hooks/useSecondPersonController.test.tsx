// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { RequestPreview, WaitingRequest } from '../domain/secondPerson.ts';
import { useSecondPersonController } from './useSecondPersonController.ts';

// AIV-P2-200: Agree is enabled only by the open request's own preview. Synthetic ids.
const answers = new Map<string, (preview: RequestPreview) => void>();
const withdraw = vi.fn(async (_input: { requestId: string }) => ({ ok: true }) as { ok: boolean; error?: string });
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../services/secondPerson.ts', () => ({
  agreeRequestAction: vi.fn(),
  refuseRequestAction: vi.fn(),
  withdrawRequestAction: (input: { requestId: string }) => withdraw(input),
  previewRequestAction: ({ requestId }: { requestId: string }) =>
    new Promise<RequestPreview>((resolve) => answers.set(requestId, resolve)),
}));

const request = (id: string) => ({ id, what: 'skill', subject: id, reason: null }) as unknown as WaitingRequest;
const shown: RequestPreview = { changes: [], refused: false };

describe('useSecondPersonController', () => {
  // SAFETY: mutation check: removed the `awaited.current === request.id` check -> this test failed (B showed A's changes)
  it("a late answer for a request that was closed never fills another request's preview", async () => {
    const hook = renderHook(() => useSecondPersonController([request('a'), request('b')]));
    act(() => hook.result.current.onOpen(request('a'), 'agree'));
    act(() => hook.result.current.onClose());
    act(() => hook.result.current.onOpen(request('b'), 'agree'));
    await act(async () => answers.get('a')?.(shown));
    expect(hook.result.current.preview).toBe('loading');
    await act(async () => answers.get('b')?.(shown));
    expect(hook.result.current.preview).toEqual(shown);
  });

  // AIV-P2-227
  it('"Take back" reads no preview, sends the take back action on Confirm and closes', async () => {
    answers.clear();
    const hook = renderHook(() => useSecondPersonController([request('a')]));
    act(() => hook.result.current.onOpen(request('a'), 'withdraw'));
    expect(answers.size).toBe(0);
    expect(withdraw).not.toHaveBeenCalled();
    await act(async () => expect(await hook.result.current.onConfirm()).toBe(true));
    expect(withdraw).toHaveBeenCalledWith({ requestId: 'a' });
    expect(hook.result.current.open).toBeNull();
  });

  it('Scenario: Taking back fails: the card stays open with the reason', async () => {
    withdraw.mockResolvedValueOnce({ ok: false, error: 'failed' });
    const hook = renderHook(() => useSecondPersonController([request('a')]));
    act(() => hook.result.current.onOpen(request('a'), 'withdraw'));
    await act(async () => expect(await hook.result.current.onConfirm()).toBe(false));
    expect(hook.result.current.open?.decision).toBe('withdraw');
    expect(hook.result.current.error).toBe('failed');
  });
});
