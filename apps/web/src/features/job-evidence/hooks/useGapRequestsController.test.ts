// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DraftOutcome, GapPerson, GapPreview } from '../domain/gaps.ts';
import { useGapRequestsController } from './useGapRequestsController.ts';

// AIV-P2-119: what the preview holds back, and what a confirm reports. Synthetic ids only.
const person = (n: number): GapPerson => ({
  candidateId: `c${n}`,
  name: `Candidate ${n}`,
  competencies: [{ id: 'llm', name: 'LLM systems in production' }],
  skills: [],
  asked: [],
  open: false,
});
const ready = (count: number): GapPreview => ({
  status: 'ready',
  people: Array.from({ length: count }, (_, i) => person(i)),
});
const start = (services: Parameters<typeof useGapRequestsController>[2], onDrafted = vi.fn()) =>
  renderHook(() => useGapRequestsController('job', onDrafted, services));

describe('useGapRequestsController', () => {
  it('drafts for ten at most and marks the rest for a later preview', async () => {
    const draft = vi.fn(async (): Promise<DraftOutcome> => ({ status: 'failed' }));
    const { result } = start({ loadGapPreview: async () => ready(11), draftGapRequests: draft });
    act(() => result.current.onOpen());
    await waitFor(() => expect(result.current.count).toBe(10));
    expect([...result.current.later]).toEqual(['c10']);
  });

  it('keeps the latest opening when an earlier read answers last', async () => {
    const { promise, resolve: answerFirst } = Promise.withResolvers<GapPreview>();
    const load = vi.fn<() => Promise<GapPreview>>().mockReturnValueOnce(promise).mockResolvedValue(ready(2));
    const { result } = start({ loadGapPreview: load, draftGapRequests: vi.fn() });
    act(() => result.current.onOpen());
    act(() => result.current.onOpen());
    await waitFor(() => expect(result.current.count).toBe(2));
    await act(async () => answerFirst(ready(5)));
    expect(result.current.count).toBe(2);
  });

  it('says who was skipped, and opens no send preview when nobody was drafted', async () => {
    const onDrafted = vi.fn();
    const skipped = [{ name: 'Candidate 0', reason: 'open_request' as const }];
    const { result } = start(
      {
        loadGapPreview: async () => ready(1),
        draftGapRequests: async () => ({ status: 'drafted', candidates: [], skipped }),
      },
      onDrafted,
    );
    act(() => result.current.onOpen());
    await waitFor(() => expect(result.current.count).toBe(1));
    await act(() => result.current.onConfirm());
    expect(result.current.skipped).toEqual(skipped);
    expect(onDrafted).not.toHaveBeenCalled();
  });
});
