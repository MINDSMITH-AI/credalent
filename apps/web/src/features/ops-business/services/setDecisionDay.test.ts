import { operatorMay, type OperatorAction, type OperatorRole } from '@credalent/ops';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setDecisionDay } from './setDecisionDay.ts';

let role: OperatorRole = 'owner';
const save = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: async (action: OperatorAction) => {
    if (!operatorMay(role, action)) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  setBusinessDecisionDay: (...args: unknown[]) => save(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  role = 'owner';
});

describe('setDecisionDay (server action)', () => {
  it('Scenario: An Owner sets the decision date, with the trimmed reason', async () => {
    await setDecisionDay({ day: '2027-01-15', reason: ' Board meets in January ' });
    expect(save).toHaveBeenCalledWith({ day: '2027-01-15', reason: 'Board meets in January' });
  });

  it('refuses a bad day or a short reason and stores nothing', async () => {
    await expect(setDecisionDay({ day: '2027-02-30', reason: 'Board meets in January' })).rejects.toThrow();
    await expect(setDecisionDay({ day: '2027-01-15', reason: 'short' })).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: changed 'business.money' to 'business.view' in setDecisionDay -> this test failed
  it('an Admin gets 403 and nothing is stored', async () => {
    role = 'admin';
    await expect(setDecisionDay({ day: '2027-01-15', reason: 'Board meets in January' })).rejects.toThrow('403');
    expect(save).not.toHaveBeenCalled();
  });
});
