/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePolling } from './usePolling.ts';

const MS = 5000;
const show = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('usePolling (AIV-P1-732)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    show(false);
  });
  afterEach(() => vi.useRealTimers());

  // SAFETY: mutation check: removed `|| document.hidden` from run() -> this test failed
  it('Scenario: a hidden tab does not poll, and returning catches up once', () => {
    const work = vi.fn();
    renderHook(() => usePolling(true, work, MS));
    vi.advanceTimersByTime(MS);
    expect(work).toHaveBeenCalledTimes(1);
    show(true);
    vi.advanceTimersByTime(MS * 4);
    expect(work).toHaveBeenCalledTimes(1);
    show(false);
    expect(work).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(MS);
    expect(work).toHaveBeenCalledTimes(3);
  });

  // SAFETY: mutation check: back() no longer restarted the interval -> this test failed (two runs 1 ms apart)
  it('Scenario: returning part-way through an interval runs once, then a full interval later', () => {
    const work = vi.fn();
    renderHook(() => usePolling(true, work, MS));
    show(true);
    vi.advanceTimersByTime(MS * 2 - 1);
    show(false);
    expect(work).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MS - 1);
    expect(work).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(work).toHaveBeenCalledTimes(2);
  });

  // SAFETY: mutation check: removed `running ||` from run() -> this test failed
  it('Scenario: runs never overlap', async () => {
    const first = Promise.withResolvers<void>();
    const work = vi.fn(() => first.promise);
    renderHook(() => usePolling(true, work, MS));
    vi.advanceTimersByTime(MS * 3);
    expect(work).toHaveBeenCalledTimes(1);
    first.resolve();
    await vi.advanceTimersByTimeAsync(MS);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it.each(['inactive', 'unmounted'])('Scenario: polling stops when %s', (how) => {
    const work = vi.fn();
    const removed = vi.spyOn(document, 'removeEventListener');
    const { rerender, unmount } = renderHook(({ active }) => usePolling(active, work, MS), {
      initialProps: { active: true },
    });
    if (how === 'inactive') rerender({ active: false });
    else unmount();
    vi.advanceTimersByTime(MS * 3);
    show(false);
    expect(work).not.toHaveBeenCalled();
    expect(removed).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('Scenario: a failed run does not end polling, sync or async', async () => {
    const work = vi
      .fn<() => unknown>()
      .mockImplementationOnce(() => {
        throw new Error('down');
      })
      .mockImplementationOnce(() => Promise.reject(new Error('down')));
    renderHook(() => usePolling(true, work, MS));
    await vi.advanceTimersByTimeAsync(MS * 3);
    expect(work).toHaveBeenCalledTimes(3);
  });

  it('ends when the work says false, and uses the newest work', () => {
    const first = vi.fn();
    const last = vi.fn(() => false);
    const { rerender } = renderHook(({ work }) => usePolling(true, work, MS), { initialProps: { work: first } });
    rerender({ work: last });
    vi.advanceTimersByTime(MS * 3);
    expect(first).not.toHaveBeenCalled();
    expect(last).toHaveBeenCalledTimes(1);
  });
});
