/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useArrivals } from './useArrivals.ts';

describe('useArrivals (AIV-P2-247)', () => {
  it('counts only a rise on a background read, from the first number read, until it is seen', () => {
    const { result } = renderHook(() => useArrivals());
    const take = (found: number, live: boolean) => act(() => result.current.take(found, live));
    take(3, true);
    expect(result.current.arrived).toBe(0);
    take(2, true);
    expect(result.current.arrived).toBe(0);
    // The person's own "Undo" put a row back: not news.
    take(3, false);
    expect(result.current.arrived).toBe(0);
    take(5, true);
    take(6, true);
    expect(result.current.arrived).toBe(3);
    act(() => result.current.onSeen());
    expect(result.current.arrived).toBe(0);
  });
});
