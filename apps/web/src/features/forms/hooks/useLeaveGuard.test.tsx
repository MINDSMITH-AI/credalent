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
  window.history.pushState(null, '', '/candidates/me');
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

  it('keeps the router’s own state on the entry it holds', () => {
    open(true);
    expect(window.history.state).toMatchObject({ __NA: true });
  });
});
