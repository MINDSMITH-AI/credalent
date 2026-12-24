// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
import { useInterviewCalendarController } from './useInterviewCalendarController.ts';
import { useNow } from './useNow.ts';

// AIV-P1-311 and AIV-P1-487: what the address holds, and today on a day off. No rows are needed for either.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
  window.matchMedia = () =>
    ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList;
});
beforeEach(() => window.history.replaceState(null, '', '/app/interviews?show=week&date=2026-11-19'));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider {...intl}>{children}</IntlProvider>;
// Saturday 21 Nov 2026, 09:40 in Dubai.
const SATURDAY = { now: new Date('2026-11-21T05:40:00.000Z'), live: true };
const calendar = () =>
  renderHook(() => useInterviewCalendarController([], SATURDAY, 'mon_fri', 'u-ayesha'), { wrapper });

describe('useInterviewCalendarController', () => {
  // SAFETY: mutation check: dropped `today` from the controller's gridOf call -> this test failed (Saturday hidden)
  it('"Today" on a Saturday shows it as a column, and "Next week" steps from the first day shown', () => {
    const { result, rerender } = calendar();
    act(() => result.current.onToday());
    rerender();
    expect(result.current.grid.hiddenDays).toEqual([0]);
    act(() => result.current.onNext());
    expect(window.location.search).toBe('?show=week&date=2026-11-23');
  });

  it('keeps the chosen interview out of the address and browser storage', () => {
    const { result } = calendar();
    act(() => result.current.onSelect('0190d4a2-0000-7000-9000-00000000000a'));
    expect(window.location.search).toBe('?show=week&date=2026-11-19');
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });
});

it('useNow moves with the clock, so a page left open over a start keeps up', () => {
  vi.useFakeTimers({ now: new Date('2026-11-16T05:40:00.000Z') });
  const { result } = renderHook(() => useNow('2026-11-16T05:00:00.000Z'));
  act(() => {
    vi.advanceTimersByTime(25 * 60_000);
  });
  expect(result.current.now.toISOString()).toBe('2026-11-16T06:05:00.000Z');
});
