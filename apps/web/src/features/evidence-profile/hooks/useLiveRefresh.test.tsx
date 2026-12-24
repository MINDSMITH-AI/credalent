/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIVE_REFRESH_LIMIT_MS, LIVE_REFRESH_MS, REASSESS_WAIT_MS } from '../domain/cvStatus.ts';
import { useCvRetryController, useLiveRefresh } from './useCvRetryController.ts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/retryCv.ts', () => ({ retryCv: async () => ({ ok: true }) }));

// AIV-P1-705: the Inbox refreshes while a CV is being read, and stops when none is (or at the shared limit).
describe('useLiveRefresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    refresh.mockClear();
  });

  it('refreshes every few seconds while active, and stops when it turns inactive', () => {
    vi.useFakeTimers();
    const { rerender } = renderHook(({ active }) => useLiveRefresh(active), { initialProps: { active: true } });
    vi.advanceTimersByTime(LIVE_REFRESH_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(2);
    rerender({ active: false });
    vi.advanceTimersByTime(LIVE_REFRESH_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('never refreshes with nothing waiting, and gives up at the limit', () => {
    vi.useFakeTimers();
    renderHook(() => useLiveRefresh(false));
    vi.advanceTimersByTime(LIVE_REFRESH_MS * 3);
    expect(refresh).not.toHaveBeenCalled();
    renderHook(() => useLiveRefresh(true));
    vi.advanceTimersByTime(LIVE_REFRESH_LIMIT_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(LIVE_REFRESH_LIMIT_MS / LIVE_REFRESH_MS);
  });

  // AIV-P1-732: a hidden tab is not refreshed while it waits. SAFETY: mutation check: removed router.refresh() from the
  // re-assess timeout -> this test failed
  it('reads once more when the re-assess wait ends in a hidden tab', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useCvRetryController());
    await act(async () => result.current.onRetry({ kind: 'reassess', candidateId: 'c1', jobId: 'j1' }));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    refresh.mockClear();
    act(() => void vi.advanceTimersByTime(REASSESS_WAIT_MS));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
