/** @vitest-environment jsdom */
import { factsToValues } from '../domain/jobFacts.ts';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeptDraft } from '../domain/draft.ts';
import { useJobSavedNotice } from './useJobSavedNotice.ts';
import { useUnsavedJobController } from './useUnsavedJobController.ts';

// AIV-P1-481: unsaved work on Add a job is kept through a refresh and guarded against a click away.
const push = vi.fn();
const addJob = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The tab's kept draft, in memory (the browser storage itself is services/draftStorage.test.ts).
const tab = vi.hoisted(() => ({ draft: null as unknown, saved: null as unknown }));
vi.mock('../services/draftStorage.ts', () => ({
  readDraft: (scope: string) => (scope === 'w1:u1' ? tab.draft : null),
  writeDraft: (_scope: string, draft: unknown) => ((tab.draft = draft), true),
  readSavedDraft: () => tab.saved,
  writeSavedDraft: (_scope: string, draft: unknown) => ((tab.saved = draft), true),
  clearDraft: () => void ((tab.draft = null), (tab.saved = null)),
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
  applicationsCloseOn: '',
  notes: '',
};
const kept: Omit<KeptDraft, 'values'> = {
  rows: [],
  typed: [],
  skills: [],
  industry: null,
  drafted: null,
  copiedFrom: null,
};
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
  tab.saved = null;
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
    const { result, rerender } = renderHook((p) => useUnsavedJobController(p), { initialProps: next });
    expect(next.restoreValues).toHaveBeenCalledWith(values);
    expect(result.current.draftSaved).toBe(true);
    rerender({ ...next, values: { ...values, title: 'Changed since' } });
    expect(result.current.draftSaved).toBe(false);
  });

  // SAFETY: mutation check: guardLeaving always got setLeavingTo -> this test failed (the Leave dialog opened)
  it('AIV-P1-E23: a draft just saved leaves without asking and is still there on coming back', () => {
    const first = renderHook(() => useUnsavedJobController(parts(true)));
    act(() => first.result.current.onSaveDraft());
    act(() => {
      clickLink('/app/jobs');
    });
    expect([first.result.current.leaving, push.mock.calls]).toEqual([false, [['/app/jobs']]]);
    first.unmount();
    const back = { ...parts(true), values: Object.fromEntries(Object.entries(values).toReversed()) as typeof values };
    const { result } = renderHook(() => useUnsavedJobController(back));
    expect(result.current.draftSaved).toBe(true);
    expect(tab.draft).not.toBeNull();
  });

  // SAFETY: mutation check: onLeave always cleared the draft -> this test failed (nothing kept)
  it('AIV-P1-E23: Leave after further typing goes back to the saved draft', () => {
    const first = renderHook((p) => useUnsavedJobController(p), { initialProps: parts(true) });
    act(() => first.result.current.onSaveDraft());
    first.rerender({ ...parts(true), values: { ...values, title: 'Changed since' } });
    act(() => {
      clickLink('/app/jobs');
    });
    expect(first.result.current.leaving).toBe(true);
    act(() => first.result.current.onLeave());
    expect(tab.draft).toEqual({ values, ...kept });
  });
});

// AIV-P1-481: "Job saved" is said once; a reload or Back finds no `saved=1` to say it again.
describe('the "Job saved" notice', () => {
  it('shows once and drops saved=1 from the address', () => {
    window.history.replaceState(null, '', '/app/jobs/j1/rubric?saved=1');
    expect(renderHook(() => useJobSavedNotice(true)).result.current).toBe(true);
    expect(window.location.pathname + window.location.search).toBe('/app/jobs/j1/rubric');
  });
});
