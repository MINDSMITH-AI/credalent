// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DefaultPlanResult } from '../domain/plans.ts';
import { useDefaultPlanController } from './useDefaultPlanController.ts';

// AIV-P5-042: the default-plan card's controller. Synthetic plans only.
const refresh = vi.fn();
const onDone = vi.fn();
const setDefaultPlan = vi.fn<(input: unknown) => Promise<DefaultPlanResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/plans.ts', () => ({ setDefaultPlan: (input: unknown) => setDefaultPlan(input) }));

const ID = '0190d4a2-0000-7000-8000-00000000b001';
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function open(isDefault = false) {
  const hook = renderHook(() =>
    useDefaultPlanController({ planId: ID, name: 'Team', isDefault, current: null }, onDone),
  );
  act(() => hook.result.current.onOpenChange(true));
  return hook;
}

describe('Make default and Remove default', () => {
  it.each([false, true])('sends the opposite of the mark (%s) with the reason, and reports it', async (isDefault) => {
    setDefaultPlan.mockResolvedValue({ ok: true });
    const hook = open(isDefault);
    expect(hook.result.current.canConfirm).toBe(false);
    act(() => hook.result.current.onReasonChange('Starter replaces Team'));
    await act(async () => {
      await hook.result.current.onConfirm();
    });
    expect(setDefaultPlan).toHaveBeenCalledWith({ planId: ID, isDefault: !isDefault, reason: 'Starter replaces Team' });
    expect(onDone).toHaveBeenCalledWith('Team', !isDefault);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('keeps the card open and names a refusal', async () => {
    setDefaultPlan.mockResolvedValue({ ok: false, error: 'unchanged' });
    const hook = open();
    act(() => hook.result.current.onReasonChange('Starter replaces Team'));
    await act(async () => {
      await expect(hook.result.current.onConfirm()).rejects.toThrow('unchanged');
    });
    expect(hook.result.current.failure).toBe('unchanged');
    expect(onDone).not.toHaveBeenCalled();
  });
});
