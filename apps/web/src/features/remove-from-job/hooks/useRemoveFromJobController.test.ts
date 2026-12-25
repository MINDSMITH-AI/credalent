/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { RemovalTarget } from '../domain/removal.ts';
import { useRemoveFromJobController } from './useRemoveFromJobController.ts';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../services/removeFromJob.ts', () => ({}));

// AIV-P1-733 "A thrown error": synthetic ids.
describe('useRemoveFromJobController', () => {
  // SAFETY: mutation check: removed the catch on restoreToJob -> this test failed (unhandled rejection, no message)
  it('a restore that throws says it failed and ends pending', async () => {
    const services = {
      removeFromJob: vi.fn(),
      countOpenRequests: vi.fn(),
      restoreToJob: vi.fn().mockRejectedValue(new Error('down')),
    };
    const { result } = renderHook(() => useRemoveFromJobController(services));
    await act(async () => result.current.onRestore({ applicationId: 'a1' } as RemovalTarget));
    expect(result.current.restoreFailed).toBe(true);
    expect(result.current.pending).toBe(false);
  });
});
