/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCloseJobController } from './useCloseJobController.ts';

// AIV-P5-070: a reopen refused at the live jobs limit says so in its card. Synthetic opaque id.
const JOB = '0190d4a2-0000-7000-8000-000000002070';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe('useCloseJobController', () => {
  it.each([
    [{ ok: false, error: 'quota_reached', feature: 'core.jobs' } as const, true],
    [{ ok: false, error: 'failed' } as const, false],
  ])('a refused reopen (%o) marks the card at the limit: %s', async (answer, atLimit) => {
    const closeJob = vi.fn(async () => answer);
    const hook = renderHook(() => useCloseJobController(JOB, true, '', { closeJob, loadUndecided: vi.fn() }));
    act(() => hook.result.current.onReasonChange('One more place.'));
    await act(async () => {
      await expect(hook.result.current.onConfirm()).rejects.toThrow();
    });
    expect(hook.result.current.atLimit).toBe(atLimit);
  });

  // AIV-P1-775 (F2)
  it('drops the reason error as soon as a reason is typed', async () => {
    const hook = renderHook(() => useCloseJobController(JOB, false, '', { closeJob: vi.fn(), loadUndecided: vi.fn() }));
    await act(async () => void (await hook.result.current.onConfirm()));
    expect(hook.result.current.reasonError).toBe(true);
    act(() => hook.result.current.onReasonChange('The role is filled.'));
    expect(hook.result.current.reasonError).toBe(false);
  });

  // AIV-P1-785 (F149)
  it('reads who still waits each time "Close job" opens, says so when it cannot, and never for a reopen', async () => {
    const loadUndecided = vi.fn(async (): Promise<{ applicationIds: string[] } | null> => ({ applicationIds: ['a1'] }));
    const services = { closeJob: vi.fn(), loadUndecided };
    const hook = renderHook(() => useCloseJobController(JOB, false, '', services));
    expect(loadUndecided).not.toHaveBeenCalled();
    await act(async () => hook.result.current.onOpenChange(true));
    expect(hook.result.current.undecided).toEqual({ applicationIds: ['a1'] });
    loadUndecided.mockResolvedValue(null);
    await act(async () => hook.result.current.onOpenChange(true));
    expect(hook.result.current.undecided).toBe('failed');
    expect(services.closeJob).not.toHaveBeenCalled();
    const reopen = renderHook(() => useCloseJobController(JOB, true, '', services));
    await act(async () => reopen.result.current.onOpenChange(true));
    expect(loadUndecided).toHaveBeenCalledTimes(2);
  });
});
