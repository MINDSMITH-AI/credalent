/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LIVE_REFRESH_LIMIT_MS, LIVE_REFRESH_MS } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { AddCvsView } from '../domain/addCvs.ts';
import { useAddCvsController } from './useAddCvsController.ts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const dialog = vi.hoisted(() => ({ open: false }));
vi.mock('@/features/add-applicants', () => ({ useAddApplicantsController: () => ({ open: dialog.open }) }));

const open = (stage: AddCvsView['stage']) =>
  renderHook((props) => useAddCvsController('j1', props.stage), { initialProps: { stage } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  refresh.mockClear();
  dialog.open = false;
});

// AIV-P1-579: opened while the save still ran, the page read "no CVs" and never looked again.
it('a page opened before the CVs are saved catches up without a reload, and stops once they are read', () => {
  const { rerender } = open('empty');
  vi.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender({ stage: 'reading' });
  vi.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(2);
  rerender({ stage: 'done' });
  vi.advanceTimersByTime(LIVE_REFRESH_MS * 3);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("time on the empty page does not shorten the reading's refresh limit", () => {
  const { rerender } = open('empty');
  vi.advanceTimersByTime(LIVE_REFRESH_LIMIT_MS - LIVE_REFRESH_MS);
  rerender({ stage: 'reading' });
  refresh.mockClear();
  vi.advanceTimersByTime(LIVE_REFRESH_LIMIT_MS);
  expect(refresh).toHaveBeenCalledTimes(LIVE_REFRESH_LIMIT_MS / LIVE_REFRESH_MS);
});

it('the empty page is not refreshed under an open Add CVs dialog, and is again once it closes', () => {
  dialog.open = true;
  const { rerender } = open('empty');
  vi.advanceTimersByTime(LIVE_REFRESH_MS * 3);
  expect(refresh).not.toHaveBeenCalled();
  dialog.open = false;
  rerender({ stage: 'empty' });
  vi.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(1);
});
