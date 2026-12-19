/** @vitest-environment jsdom */
import { factsToValues } from '../domain/jobFacts.ts';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeptDraft } from '../domain/draft.ts';
import { useUnsavedJobController } from './useUnsavedJobController.ts';

// AIV-P1-481: unsaved work on Add a job is kept through a refresh and guarded against a click away.
const push = vi.fn();
const addJob = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The tab's kept draft, in memory (the browser storage itself is services/draftStorage.test.ts).
const tab = vi.hoisted(() => ({ draft: null as unknown }));
vi.mock('../services/draftStorage.ts', () => ({
  readDraft: (scope: string) => (scope === 'w1:u1' ? tab.draft : null),
  writeDraft: (_scope: string, draft: unknown) => void (tab.draft = draft),
  clearDraft: () => void (tab.draft = null),
}));

vi.mock('../services/addJob.ts', () => ({ addJob }));

const values = {
  jobType: 'product_management',
  seniorityTrack: '',
  seniorityLevel: '',
  ...factsToValues(null),
  title: 'Refresh test',
  description: '',
  team: '',
  clientId: '',
  location: '',
  hiringOwnerUserId: '',
  workMode: '',
  notes: '',
};
const kept: Omit<KeptDraft, 'values'> = { rows: [], typed: [], industry: null, drafted: null, copiedFrom: null };
const parts = (unsaved: boolean) => ({
  scope: 'w1:u1',
  unsaved,
  values,
  kept,
  restoreValues: vi.fn(),
  restoreRows: vi.fn(),
  onReset: vi.fn(),
});
const clickLink = (href: string) => {
  const link = document.createElement('a');
  link.href = href;
  document.body.append(link);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  link.dispatchEvent(event);
  link.remove();
  return event;
};

beforeEach(() => {
  vi.resetAllMocks();
  tab.draft = null;
});
afterEach(cleanup);

describe('Add a job keeps unsaved work (AIV-P1-481)', () => {
  it('keeps the draft while unsaved, and restores it on the next mount', () => {
    const first = renderHook(() => useUnsavedJobController(parts(true)));
    expect(tab.draft).toEqual({ values, ...kept });
    first.unmount();

    const next = parts(false);
    const { result } = renderHook(() => useUnsavedJobController(next));
    expect(next.restoreValues).toHaveBeenCalledWith(values);
    expect(next.restoreRows).toHaveBeenCalledWith(expect.objectContaining(kept));
    expect(result.current.restored).toBe(true);
  });

  it('Start again clears the kept draft and empties the page', () => {
    tab.draft = { values, ...kept };
    const p = parts(true);
    const { result } = renderHook(() => useUnsavedJobController(p));
    act(() => result.current.onStartAgain());
    expect([tab.draft, p.onReset.mock.calls.length]).toEqual([null, 1]);
  });

  // SAFETY: mutation check: guardLeaving never called onLink -> this test failed (no Leave dialog)
  it('Scenario: Leaving with unsaved work asks first: Stay keeps the page, Leave clears the draft and goes', () => {
    const { result } = renderHook(() => useUnsavedJobController(parts(true)));
    let event: MouseEvent | undefined;
    act(() => {
      event = clickLink('/app/jobs');
    });
    expect([event?.defaultPrevented, result.current.leaving]).toEqual([true, true]);
    act(() => result.current.onStay());
    expect(result.current.leaving).toBe(false);

    act(() => {
      clickLink('/app/jobs');
    });
    act(() => result.current.onLeave());
    expect(push).toHaveBeenCalledWith('/app/jobs');
    expect(tab.draft).toBeNull();
  });

  it('nothing is guarded or kept with nothing typed', () => {
    const { result } = renderHook(() => useUnsavedJobController(parts(false)));
    expect(clickLink('/app/jobs').defaultPrevented).toBe(false);
    expect([result.current.leaving, tab.draft]).toEqual([false, null]);
  });

  // SAFETY: mutation check: onSaveDraft also called addJob -> this test failed (a server job was created)
  it('Save draft keeps the half-made job in this browser tab at once and creates no job on the server', () => {
    const { result } = renderHook(() => useUnsavedJobController(parts(true)));
    tab.draft = null; // the automatic keep, so only "Save draft" can write it again
    expect(result.current.draftSaved).toBe(false);
    act(() => result.current.onSaveDraft());
    expect(tab.draft).toEqual({ values, ...kept });
    expect(result.current.draftSaved).toBe(true);
    expect(addJob).not.toHaveBeenCalled();
  });

  it('a saved draft is resumed on the next mount, and the status goes once something changes', () => {
    const first = renderHook(() => useUnsavedJobController(parts(true)));
    act(() => first.result.current.onSaveDraft());
    first.rerender();
    first.unmount();
    const next = parts(false);
    const { result } = renderHook(() => useUnsavedJobController(next));
    expect(next.restoreValues).toHaveBeenCalledWith(values);
    expect(result.current.draftSaved).toBe(false);
  });
});
