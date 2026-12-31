// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLeaveGuard } from './useLeaveGuard.ts';

// AIV-P1-788 (F20): the browser's Back inside the app asks before unsent work is lost. jsdom's history is the real
// traversal: entries, `go` and `popstate`.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const path = () => window.location.pathname;
const pressBack = () =>
  act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
const open = (dirty: boolean) => renderHook((props) => useLeaveGuard(props.dirty), { initialProps: { dirty } });

beforeEach(() => {
  window.history.pushState({ __NA: true }, '', '/candidates/me');
  window.history.pushState({ __NA: true }, '', '/candidates/me/requests/r1');
});
afterEach(cleanup);

describe('Scenario: Back warns about unsent work (F20)', () => {
  // SAFETY: mutation check: `isDirty()` false in guardBack's popped -> this test failed (Back left the page)
  it('asks and stays, again after "keep editing"; discarding goes back', async () => {
    const { result } = open(true);
    await pressBack();
    expect([path(), result.current.asking]).toEqual(['/candidates/me/requests/r1', true]);
    act(() => result.current.onKeepEditing());
    expect(result.current.asking).toBe(false);
    await pressBack();
    expect([path(), result.current.asking]).toEqual(['/candidates/me/requests/r1', true]);
    act(() => result.current.onDiscard());
    await waitFor(() => expect(path()).toBe('/candidates/me'));
    expect(result.current.asking).toBe(false);
  });

  it('a page with nothing unsent goes back at once', async () => {
    const { result } = open(false);
    await pressBack();
    expect([path(), result.current.asking]).toEqual(['/candidates/me', false]);
  });

  it('once saved, one press goes back without asking', async () => {
    const { result, rerender } = open(true);
    rerender({ dirty: false });
    await pressBack();
    await waitFor(() => expect(path()).toBe('/candidates/me'));
    expect(result.current.asking).toBe(false);
  });

  // SAFETY: mutation check: `!armed` taken out of guardBack's arm -> this test failed (Leave stayed on the page)
  it('a refresh that drops the mark after a save adds no second entry: Leave still leaves', async () => {
    const { result, rerender } = open(true);
    rerender({ dirty: false });
    window.history.replaceState({ __NA: true }, '');
    rerender({ dirty: true });
    await pressBack();
    expect([path(), result.current.asking]).toEqual(['/candidates/me/requests/r1', true]);
    act(() => result.current.onDiscard());
    await waitFor(() => expect(path()).toBe('/candidates/me'));
  });

  // SAFETY: mutation check: the state check taken out of guardBack's popped -> this test failed (the link asked)
  it('a link within the page asks nothing, and Back after it still does', async () => {
    const { result } = open(true);
    await act(async () => {
      window.location.hash = 'main';
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(window.location.hash).toBe('#main');
    expect(result.current.asking).toBe(false);
    await pressBack();
    expect(result.current.asking).toBe(false);
    await pressBack();
    expect([path(), result.current.asking]).toEqual(['/candidates/me/requests/r1', true]);
  });

  it('a jump over several entries leaves no entry behind', async () => {
    const { result } = open(true);
    const before = window.history.length;
    await act(async () => {
      window.history.go(-2);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect([path(), result.current.asking, window.history.length]).toEqual(['/candidates/me', false, before]);
    expect(window.history.state).toEqual({ __NA: true });
  });

  it('keeps the router’s own state on the entry it holds', () => {
    open(true);
    expect(window.history.state).toMatchObject({ __NA: true });
  });
});
