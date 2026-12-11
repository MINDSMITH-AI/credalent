// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PutOnSaleResult } from '../domain/plans.ts';
import { usePutOnSaleController } from './usePutOnSaleController.ts';

// AIV-P5-027: the "Put on sale" card's controller. Synthetic plans only.
const refresh = vi.fn();
const onDone = vi.fn();
const putOnSale = vi.fn<(input: unknown) => Promise<PutOnSaleResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/plans.ts', () => ({ putOnSale: (input: unknown) => putOnSale(input) }));

const ID = '0190d4a2-0000-7000-8000-00000000b001';
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function open() {
  const hook = renderHook(() => usePutOnSaleController(ID, 'Plus for graduates', onDone));
  act(() => hook.result.current.onOpenChange(true));
  return hook;
}

describe('Scenario: Put on sale needs a reason', () => {
  it('cannot be confirmed until the reason is long enough, and sends nothing before that', () => {
    const hook = open();
    expect(hook.result.current.canConfirm).toBe(false);
    act(() => hook.result.current.onReasonChange('too short'));
    expect(hook.result.current.canConfirm).toBe(false);
    act(() => hook.result.current.onReasonChange('Finance approved AED 29'));
    expect(hook.result.current.canConfirm).toBe(true);
    expect(putOnSale).not.toHaveBeenCalled();
  });

  it('sends the plan and the reason, closes, and tells the list which plan is on sale', async () => {
    putOnSale.mockResolvedValue({ ok: true });
    const hook = open();
    act(() => hook.result.current.onReasonChange('Finance approved AED 29'));
    await act(async () => {
      expect(await hook.result.current.onConfirm()).toBe(true);
    });
    expect(putOnSale).toHaveBeenCalledWith({ planId: ID, reason: 'Finance approved AED 29' });
    expect(hook.result.current.open).toBe(false);
    expect(onDone).toHaveBeenCalledWith('Plus for graduates');
    expect(refresh).toHaveBeenCalledOnce();
  });

  // Mutation run: returning false instead of throwing for a refusal made this test fail.
  it.each(['reason_required', 'not_found', 'not_a_draft'] as const)(
    'rejects for %s, so the card shows its failure line, and names it',
    async (error) => {
      putOnSale.mockResolvedValue({ ok: false, error });
      const hook = open();
      act(() => hook.result.current.onReasonChange('Finance approved AED 29'));
      await act(async () => {
        await expect(hook.result.current.onConfirm()).rejects.toThrow(error);
      });
      expect(hook.result.current.failure).toBe(error);
      expect(onDone).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    },
  );
});
