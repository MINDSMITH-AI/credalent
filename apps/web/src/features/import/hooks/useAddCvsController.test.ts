/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LIVE_REFRESH_MS } from '@/features/evidence-profile/domain/cvStatus.ts';
import { useAddCvsController } from './useAddCvsController.ts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  refresh.mockClear();
});

// AIV-P1-579, Scenario: The import page catches up when it is opened before the CVs are saved.
// SAFETY: mutation check: refreshed only while `reading` -> the `empty` row failed
it.each([
  ['empty', 1],
  ['reading', 1],
  ['waiting', 0],
  ['done', 0],
] as const)('a page opened on "%s" refreshes itself %i time(s) in one interval', (stage, times) => {
  renderHook(() => useAddCvsController('job-1', stage));
  vi.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(times);
});

it('an empty page does not refresh under the open Add CVs dialog', () => {
  const { result } = renderHook(() => useAddCvsController('job-1', 'empty'));
  act(() => result.current.upload.onOpenChange(true));
  vi.advanceTimersByTime(LIVE_REFRESH_MS * 3);
  expect(refresh).not.toHaveBeenCalled();
});
