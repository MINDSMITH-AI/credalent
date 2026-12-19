// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, type InboxData } from '../domain/inbox.ts';
import { useInboxController } from './useInboxController.ts';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('../services/viewUrl.ts', () => ({ replaceViewInUrl: vi.fn() }));

afterEach(cleanup);

const row = (n: number) => ({ personId: `p${n}`, sources: ['email'], firstPass: { status: 'waiting' }, jobs: 1 });
const data = {
  rows: Array.from({ length: PAGE_SIZE * 2 + 3 }, (_, i) => row(i)),
  worth: [],
  jobs: [],
} as unknown as InboxData;

describe('useInboxController paging (AIV-P1-692)', () => {
  it('shows one page, moves, clamps past the end and goes back to page one on a new view', () => {
    const { result } = renderHook(() => useInboxController(data));
    expect([result.current.rows.length, result.current.pages, result.current.total]).toEqual([10, 3, 23]);
    act(() => result.current.onPageChange(9));
    expect([result.current.page, result.current.from, result.current.rows.length]).toEqual([2, 20, 3]);
    act(() => result.current.onViewChange('everyone'));
    expect(result.current.page).toBe(0);
  });
});
