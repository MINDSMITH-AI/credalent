import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveAlertLines } from './alertLines.ts';

// AIV-P5-024: the action checks the permission before it reads its input, and validates it (AGENTS.md 1.3, 3.7).
const platformOperator = vi.fn(async (_action: string) => ({}));
const setAlertLines = vi.fn(async () => {});
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => platformOperator(action),
  setAlertLines: (...args: []) => setAlertLines(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const lines = { agreementMin: 70, overridesMax: 30, disputesMax: 2 };
const reason = 'Pilot customers still tuning rubrics';

beforeEach(() => vi.clearAllMocks());

describe('saveAlertLines', () => {
  it('saves valid lines as an operator who may run quality checks', async () => {
    await saveAlertLines({ lines, reason });
    expect(platformOperator).toHaveBeenCalledWith('quality.run');
    expect(setAlertLines).toHaveBeenCalledExactlyOnceWith(lines, reason);
  });

  // SAFETY: mutation check: removed `await platformOperator('quality.run')` from the action -> this test failed
  it('refuses anyone else before anything is saved', async () => {
    platformOperator.mockRejectedValueOnce(new Error('403'));
    await expect(saveAlertLines({ lines, reason })).rejects.toThrow('403');
    expect(setAlertLines).not.toHaveBeenCalled();
  });

  it.each([
    ['a short reason', { lines, reason: 'short' }],
    ['a percent over 100', { lines: { ...lines, overridesMax: 101 }, reason }],
    ['an unknown line', { lines: { ...lines, extra: 1 }, reason }],
  ])('refuses %s', async (_label, input) => {
    await expect(saveAlertLines(input)).rejects.toThrow();
    expect(setAlertLines).not.toHaveBeenCalled();
  });
});
