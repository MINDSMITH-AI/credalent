// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { usePlanNextController } from './usePlanNextController.ts';

const plan = vi.hoisted(() => vi.fn());
vi.mock('../services/planNextRound.ts', () => ({ planNextRound: plan }));

// AIV-P1-799 (R34): a list opens Interviews once the round is there, and stays to say why when it is not.
it.each([
  ['planned', 1],
  ['next_round_planned', 1],
  ['round_not_in_plan', 0],
  ['refused', 0],
] as const)('after "%s" the next page opens %i times', async (outcome, times) => {
  plan.mockResolvedValue(outcome);
  const onPlanned = vi.fn();
  const { result } = renderHook(() => usePlanNextController(onPlanned));
  await act(async () => result.current.onPlan('i-1'));
  expect(onPlanned).toHaveBeenCalledTimes(times);
  expect(result.current).toMatchObject({ outcome, interviewId: 'i-1' });
});
