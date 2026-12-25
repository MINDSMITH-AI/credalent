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
    const hook = renderHook(() => useCloseJobController(JOB, true, 'One more place.', '', { closeJob }));
    await act(async () => {
      await expect(hook.result.current.onConfirm()).rejects.toThrow();
    });
    expect(hook.result.current.atLimit).toBe(atLimit);
  });
});
