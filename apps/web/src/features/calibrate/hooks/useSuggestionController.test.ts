/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SuggestionView } from '../domain/suggestion.ts';
import { useSuggestionController } from './useSuggestionController.ts';

// AIV-P2-072: the suggested scoring guide change. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-8000-000000007201';
const V2 = '0190d4a2-0000-7000-8000-000000007202';
const WEIGHTS = [
  { competencyId: '0190d4a2-0000-7000-8000-000000007203', from: 15, to: 20 },
  { competencyId: '0190d4a2-0000-7000-8000-000000007204', from: 60, to: 55 },
];
const VIEWS = [{ candidateId: '0190d4a2-0000-7000-8000-000000007205', userId: '0190d4a2-0000-7000-8000-000000007206' }];
const SUGGESTED: SuggestionView = {
  status: 'suggested',
  rubricVersionId: V2,
  version: 2,
  raised: [{ name: 'Product judgement', from: 15, to: 20 }],
  lowered: [{ name: 'Python service engineering', points: 5 }],
  weights: WEIGHTS,
  views: VIEWS,
  drafted: 0,
  moves: [{ name: 'Rana Malik', from: 19, to: 8 }],
  topThreeSame: true,
};
const services = {
  suggestRubricChange: vi.fn(),
  proposeRubricChange: vi.fn(),
  keepRubricVersion: vi.fn(),
};
const setup = (reasons: number | null = 2) =>
  renderHook(({ n }) => useSuggestionController(JOB, n, services), { initialProps: { n: reasons } });

beforeEach(() => {
  vi.resetAllMocks();
  services.suggestRubricChange.mockResolvedValue(SUGGESTED);
});

describe('useSuggestionController', () => {
  it('asks once when the page opens, and again only when the number of reasons changes', async () => {
    const { result, rerender } = setup();
    expect(result.current.view).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.view).toEqual(SUGGESTED));
    rerender({ n: 2 });
    expect(services.suggestRubricChange).toHaveBeenCalledTimes(1);
    rerender({ n: 3 });
    expect(result.current.view).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.view).toEqual(SUGGESTED));
    expect(services.suggestRubricChange).toHaveBeenCalledTimes(2);
  });

  it('asks nothing while there is no calibration', () => {
    setup(null);
    expect(services.suggestRubricChange).not.toHaveBeenCalled();
  });

  it('says no change when the server cannot be reached', async () => {
    services.suggestRubricChange.mockRejectedValue(new Error('offline'));
    const { result } = setup();
    await waitFor(() => expect(result.current.view).toEqual({ status: 'none' }));
  });

  it('Scenario: Propose a new version: sends the suggestion back and shows where it went', async () => {
    services.proposeRubricChange.mockResolvedValue({ ok: true, version: 3, owner: 'Head of Engineering' });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.status).toBe('suggested'));
    await act(async () => result.current.onPropose());
    expect(services.proposeRubricChange).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      rubricVersionId: V2,
      weights: WEIGHTS,
      views: VIEWS,
    });
    expect(result.current.view).toEqual({ status: 'proposed', version: 3, inForce: 2, owner: 'Head of Engineering' });
  });

  it('keeps the suggestion and says why when a proposal is refused as stale', async () => {
    services.proposeRubricChange.mockResolvedValue({ ok: false, error: 'stale' });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.status).toBe('suggested'));
    await act(async () => result.current.onPropose());
    expect(result.current.view).toEqual(SUGGESTED);
    expect(result.current.error).toBe('stale');
  });

  it('Scenario: Keep the current version: records it and says so', async () => {
    services.keepRubricVersion.mockResolvedValue({ ok: true });
    const { result } = setup();
    await waitFor(() => expect(result.current.view.status).toBe('suggested'));
    await act(async () => result.current.onKeep());
    expect(services.keepRubricVersion).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, rubricVersionId: V2 });
    expect(result.current.view).toEqual({ status: 'kept', version: 2 });
    expect(services.proposeRubricChange).not.toHaveBeenCalled();
  });
});
