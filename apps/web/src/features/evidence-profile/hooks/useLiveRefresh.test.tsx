/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIVE_REFRESH_LIMIT_MS, LIVE_REFRESH_MS } from '../domain/cvStatus.ts';
import { useLiveRefresh } from './useCvRetryController.ts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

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
});
