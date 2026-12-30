/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NEEDS_YOU_POLL_MS, useNeedsYouArrivals } from './useNeedsYouArrivals.ts';

// AIV-P2-247: the candidate's arrivals, over a stood-in count route.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const count = vi.fn<() => Response>();
const minute = () => act(() => vi.advanceTimersByTimeAsync(NEEDS_YOU_POLL_MS));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => count());
  refresh.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('counts a rise over the number the header drew, keeps the number in the header the same, and follows my own changes', async () => {
  count.mockImplementation(() => Response.json({ waiting: 2 }));
  const { result, rerender } = renderHook(({ drawn }) => useNeedsYouArrivals(drawn), { initialProps: { drawn: 2 } });
  await minute();
  expect(result.current.arrived).toBe(0);
  count.mockImplementation(() => Response.json({ waiting: 3 }));
  await minute();
  expect(result.current.arrived).toBe(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => result.current.onSeen());
  rerender({ drawn: 3 });
  // I cleared two rows and put one back: the header was drawn again each time.
  rerender({ drawn: 1 });
  rerender({ drawn: 2 });
  count.mockImplementation(() => Response.json({ waiting: 2 }));
  await minute();
  expect(result.current.arrived).toBe(0);
  expect(refresh).toHaveBeenCalledTimes(1);
  // Read on another device: the header follows a fall too, with no toast.
  count.mockImplementation(() => Response.json({ waiting: 0 }));
  await minute();
  expect(result.current.arrived).toBe(0);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('ignores a read that was under way while the header was drawn again', async () => {
  const late = Promise.withResolvers<Response>();
  count.mockImplementation(() => late.promise as never);
  const { result, rerender } = renderHook(({ drawn }) => useNeedsYouArrivals(drawn), { initialProps: { drawn: 3 } });
  await minute();
  // I cleared a row meanwhile.
  rerender({ drawn: 2 });
  late.resolve(Response.json({ waiting: 3 }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.arrived).toBe(0);
  expect(refresh).not.toHaveBeenCalled();
});

it('stops asking once the session is gone', async () => {
  count.mockImplementation(() => new Response(null, { status: 401 }));
  renderHook(() => useNeedsYouArrivals(0));
  await minute();
  await minute();
  expect(count).toHaveBeenCalledTimes(1);
});
