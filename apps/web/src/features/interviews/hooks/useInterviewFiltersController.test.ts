// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
import { interviewsHref } from '@/features/jobs-list/domain/jobsList.ts';
import { useInterviewFiltersController } from './useInterviewFiltersController.ts';

const JOB = '0190d4a2-0000-7000-9000-00000000000a';

beforeEach(() => {
  window.history.replaceState(null, '', '/app/interviews');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

// Scenario: Filters never leave the page.
// SAFETY: mutation check: wrote the search text to the URL in onSearch -> 'keeps a candidate search out' failed.
describe('useInterviewFiltersController', () => {
  it('keeps a candidate search out of the URL and browser storage, and Clear filters resets everything', () => {
    const { result } = renderHook(() => useInterviewFiltersController());
    act(() => {
      result.current.onFilter('job', JOB);
      result.current.onFilter('round', '1');
      result.current.onSearch('Sara');
    });
    expect(window.location.search).toBe(`?job=${JOB}&round=1`);
    expect(window.location.href).not.toContain('Sara');
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain('Sara');
    expect(result.current.search).toBe('Sara');
    act(() => result.current.onClear());
    expect(window.location.search).toBe('');
    expect(result.current.search).toBe('');
  });

  // AIV-P1-711: the Jobs card's count links end in these values.
  it.each(['to-schedule', 'upcoming', 'scorecards-due'] as const)("?tab=%s opens a job's page on that tab", (tab) => {
    window.history.replaceState(null, '', interviewsHref(JOB, tab));
    expect(renderHook(() => useInterviewFiltersController('job')).result.current.tab).toBe(tab);
  });

  it('keeps the tab while the filters clear', () => {
    const { result } = renderHook(() => useInterviewFiltersController());
    act(() => {
      result.current.onTab('scorecards-due');
      result.current.onFilter('status', 'scorecard_due');
      result.current.onClear();
    });
    expect(window.location.search).toBe('?tab=scorecards-due');
  });
});
