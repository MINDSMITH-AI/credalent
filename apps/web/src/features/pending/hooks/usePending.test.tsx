/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePending } from './usePending.ts';

describe('usePending (AIV-P1-733)', () => {
  it('Scenario: success: pending until it settles, and the result reaches the caller', async () => {
    const sent = Promise.withResolvers<string>();
    const { result } = renderHook(() => usePending());
    let answer: Promise<string | undefined> = Promise.resolve(undefined);
    act(() => {
      answer = result.current[1](() => sent.promise);
    });
    expect(result.current[0]).toBe(true);
    await act(async () => sent.resolve('saved'));
    expect(await answer).toBe('saved');
    expect(result.current[0]).toBe(false);
  });

  // SAFETY: mutation check: removed `if (busy.current) return undefined` -> this test failed
  it('Scenario: a second call while one runs is ignored', async () => {
    const sent = Promise.withResolvers<void>();
    const work = vi.fn(() => sent.promise);
    const { result } = renderHook(() => usePending());
    let second: Promise<void | undefined> = Promise.resolve();
    // Both in one tick, before the button could be drawn disabled.
    act(() => {
      void result.current[1](work);
      second = result.current[1](work);
    });
    expect(await second).toBeUndefined();
    expect(work).toHaveBeenCalledTimes(1);
    await act(async () => sent.resolve());
    await act(() => result.current[1](work));
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('Scenario: a thrown error ends pending and reaches the caller, who shows its own failure', async () => {
    const { result } = renderHook(() => usePending());
    let caught: unknown;
    await act(() =>
      result.current[1](() => Promise.reject(new Error('down'))).catch((error: unknown) => (caught = error)),
    );
    expect(caught).toBeInstanceOf(Error);
    expect(result.current[0]).toBe(false);
  });
});
