// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCvCheckController } from './useCvCheckController.ts';

vi.mock('../services/checkCv.ts', () => ({
  checkCv: async () => ({ phase: 'done', result: { checks: [], rows: [], passed: 0 } }),
}));

describe('one job at a time (AIV-P3-011)', () => {
  // Mutation check: removed setState from onJob -> this test failed
  it('drops the last result when another job is chosen', async () => {
    const { result } = renderHook(() => useCvCheckController([], 'senior-ai-engineer-1'));
    act(() => result.current.onFile(new File(['x'], 'sara-cv.pdf')));
    await act(() => result.current.onRun());
    expect(result.current.state.phase).toBe('done');
    act(() => result.current.onJob('qa-automation-engineer-2'));
    expect([result.current.job, result.current.state.phase]).toEqual(['qa-automation-engineer-2', 'idle']);
  });
});
