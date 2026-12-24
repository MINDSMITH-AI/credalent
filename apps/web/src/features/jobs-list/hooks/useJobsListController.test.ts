/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useJobsListController } from './useJobsListController.ts';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

describe('useJobsListController (AIV-P1-006)', () => {
  it('keeps the chosen tab in the URL, so a reload opens it again; Open leaves no filter behind', () => {
    window.history.replaceState(null, '', '/app/jobs');
    const { result } = renderHook(() => useJobsListController([]));
    act(() => result.current.onFilterChange('drafts'));
    expect(window.location.search).toBe('?filter=drafts');
    expect(renderHook(() => useJobsListController([])).result.current.filter).toBe('drafts');
    act(() => result.current.onFilterChange('active'));
    expect(window.location.search).toBe('');
  });
});
