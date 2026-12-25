/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, type EvidenceRow, type JobEvidenceData, type RequestLine } from '../domain/jobEvidence.ts';
import { useEvidenceMatrixController } from './useEvidenceMatrixController.ts';

// Evidence redesign (Dec 2026): filter, search, pages and a selection that lasts across them. The server action is
// replaced. Synthetic ids and names only.
vi.mock('../services/loadRowEvidence.ts', () => ({ loadRowEvidence: vi.fn() }));

const person = (i: number, request: RequestLine): EvidenceRow => ({
  personId: `p${String(i).padStart(2, '0')}`,
  name: `Candidate ${String(i).padStart(2, '0')}`,
  cells: { llm: 'claim' },
  nothingBacked: false,
  needsMet: false,
  request,
});
// 30 not asked, 3 waiting: six pages of six, the last holding three.
const rows = [
  ...Array.from({ length: 30 }, (_, i) => person(i, { status: 'none' })),
  ...Array.from({ length: 3 }, (_, i) => person(30 + i, { status: 'sent', sentAt: null, state: 'sentByEmail' })),
];
const data: Extract<JobEvidenceData, { status: 'ready' }> = {
  status: 'ready',
  jobId: '0190d4a2-0000-7000-9000-000000001051',
  jobTitle: 'Senior AI Engineer',
  columns: [{ competencyId: 'llm', name: 'LLM systems in production', needed: 4, weightPercent: 100 }],
  rows,
  requests: true,
  gaps: 'ask',
  read: { count: 33, total: 33, unread: 0, all: 'yes' },
};
const setup = (load = vi.fn(async () => ({ status: 'ready' as const, cards: [] }))) =>
  renderHook(() => useEvidenceMatrixController(data, load));

describe('useEvidenceMatrixController', () => {
  it('pages through the filtered rows and goes back to page one on a new filter or search', () => {
    const { result } = setup();
    expect(result.current.rows).toHaveLength(PAGE_SIZE);
    expect(result.current.pages).toBe(4);
    act(() => result.current.onPage(3));
    expect(result.current.rows).toHaveLength(3);
    act(() => result.current.onFilter('waiting'));
    expect(result.current.page).toBe(0);
    expect(result.current.rows.map((r) => r.personId)).toEqual(['p30', 'p31', 'p32']);
    act(() => result.current.onQuery('candidate 31'));
    expect(result.current.rows.map((r) => r.personId)).toEqual(['p31']);
  });

  // SAFETY: mutation check: scope built from the page's rows -> this test failed (10 selected, not 15)
  it('the header checkbox ticks every filtered candidate not yet asked, on every page, and nobody already asked', () => {
    const { result } = setup();
    expect(result.current.scope).toBe(30);
    act(() => result.current.onToggleScope());
    expect(result.current.selectedRows).toHaveLength(30);
    expect(result.current.selectedRows.every((r) => r.request?.status === 'none')).toBe(true);
    // Ticks last across pages.
    act(() => result.current.onPage(1));
    expect(result.current.selectedRows).toHaveLength(30);
    act(() => result.current.onToggleScope());
    expect(result.current.selectedRows).toHaveLength(0);
  });

  it('a tick outside the filter is not asked; Clear selection drops every tick', () => {
    const { result } = setup();
    act(() => result.current.onToggleRow('p01'));
    act(() => result.current.onToggleRow('p02'));
    expect(result.current.selectedRows.map((r) => r.personId)).toEqual(['p01', 'p02']);
    act(() => result.current.onQuery('candidate 02'));
    expect(result.current.selectedRows.map((r) => r.personId)).toEqual(['p02']);
    act(() => result.current.onClearSelection());
    act(() => result.current.onQuery(''));
    expect(result.current.selectedRows).toEqual([]);
  });

  it('nothing is ticked until a person ticks it', () => {
    const { result } = setup();
    expect(result.current.selectedRows).toEqual([]);
  });

  it('chooses the first candidate of the page, reads its evidence once, and reads again on retry', async () => {
    const load = vi.fn(async () => ({ status: 'ready' as const, cards: [] }));
    const { result } = setup(load);
    expect(result.current.active?.personId).toBe('p00');
    await waitFor(() => expect(result.current.evidence).toEqual({ status: 'ready', cards: [] }));
    expect(load).toHaveBeenCalledWith({ candidateId: 'p00', jobId: data.jobId });
    act(() => result.current.onActive('p01'));
    expect(result.current.active?.personId).toBe('p01');
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    act(() => result.current.onActive('p00'));
    expect(load).toHaveBeenCalledTimes(2);
    load.mockRejectedValueOnce(new Error('offline'));
    act(() => result.current.onActive('p02'));
    await waitFor(() => expect(result.current.evidence).toEqual({ status: 'failed' }));
    act(() => result.current.onRetryRow('p02'));
    await waitFor(() => expect(result.current.evidence).toEqual({ status: 'ready', cards: [] }));
  });

  it('opens the detail screen on a choice, not on an arrow key, and goes back to the list', () => {
    const { result } = setup(vi.fn(async () => ({ status: 'ready' as const, cards: [] })));
    act(() => result.current.onActive('p03'));
    expect(result.current.detailOpen).toBe(false);
    act(() => result.current.onOpen('p04'));
    expect(result.current.active?.personId).toBe('p04');
    expect(result.current.detailOpen).toBe(true);
    act(() => result.current.onBack());
    expect(result.current.detailOpen).toBe(false);
  });

  it('a new filter, search or sort leaves the detail screen, so it is never empty', () => {
    const { result } = setup();
    for (const change of [
      () => result.current.onFilter('waiting'),
      () => result.current.onQuery('zz'),
      () => result.current.onSort('name'),
    ]) {
      act(() => result.current.onFilter('all'));
      act(() => result.current.onQuery(''));
      act(() => result.current.onSort('gap'));
      act(() => result.current.onOpen('p00'));
      expect(result.current.detailOpen).toBe(true);
      act(change);
      expect(result.current.detailOpen).toBe(false);
    }
  });

  it('closes the detail screen when the chosen candidate leaves the list, never showing another’s', () => {
    const { result } = setup();
    act(() => result.current.onOpen('p31'));
    act(() => result.current.onFilter('notAsked'));
    expect(result.current.detailOpen).toBe(false);
    act(() => result.current.onOpen('p01'));
    expect(result.current.detailOpen).toBe(true);
  });

  it('falls back to the first row of the page when the chosen candidate is on another page', () => {
    const { result } = setup(vi.fn(async () => ({ status: 'ready' as const, cards: [] })));
    act(() => result.current.onActive('p03'));
    act(() => result.current.onPage(1));
    expect(result.current.active?.personId).toBe('p10');
  });
});
