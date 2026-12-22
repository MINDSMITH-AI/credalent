// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toPeople } from '../domain/people.ts';
import { usePeopleController } from './usePeopleController.ts';

// Owner, 19 Dec 2026: "In a live process" is paged, 20 a page. Synthetic cast only.
let query = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query) }));

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `a${i}`,
    personId: `p${i}`,
    name: `Person ${i}`,
    stage: 'new' as const,
    score: {
      rank: i + 1,
      backedScore: 50,
      upperBound: 60,
      verifiedScore: null,
      skills: [],
      meetsNeed: 0,
      competencyCount: 1,
      confidence: 'High' as const,
      assessedAt: new Date('2026-11-14T08:00:00.000Z'),
      missing: [],
      investigate: [],
      band: null,
    },
  }));
const data = (n: number) => toPeople([{ id: 'j1', title: 'Senior AI Engineer', rows: rows(n) }]);

describe('usePeopleController paging', () => {
  it('shows 10 of 21 on page 1 of 3 and moves on', () => {
    query = '';
    const { result } = renderHook(() => usePeopleController(data(21)));
    expect([result.current.rows.length, result.current.pages, result.current.total]).toEqual([10, 3, 21]);
    act(() => result.current.onPage(2));
    expect([result.current.rows.length, result.current.page]).toEqual([1, 2]);
  });

  it('goes back to the first page when a filter changes', () => {
    query = '';
    const { result, rerender } = renderHook(() => usePeopleController(data(21)));
    act(() => result.current.onPage(2));
    query = 'tab=ready';
    rerender();
    expect(result.current.page).toBe(0);
  });

  it('clamps a page the list no longer reaches', () => {
    query = '';
    let n = 21;
    const { result, rerender } = renderHook(() => usePeopleController(data(n)));
    act(() => result.current.onPage(2));
    n = 15;
    rerender();
    expect(result.current.page).toBe(1);
  });

  it('searches the loaded people by name and starts again at page 1', () => {
    query = '';
    const { result } = renderHook(() => usePeopleController(data(21)));
    act(() => result.current.onPage(2));
    act(() => result.current.onQueryChange('person 2'));
    // "Person 2" and "Person 20".
    expect([result.current.total, result.current.page]).toEqual([2, 0]);
  });
});
