import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fullBook, month } from '../domain/peopleBook.fixture.ts';
import { saveWhatIfGoals } from './saveWhatIfGoals.ts';

const operator = vi.hoisted(() => ({
  platformOperator: vi.fn(async () => ({})),
  notInPilot: vi.fn(),
  businessBook: vi.fn(),
  saveBusinessMonth: vi.fn(),
}));
vi.mock('@/server/operator', () => operator);
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const goals = { salesMinor: 1, profitMinor: -1, newCompanies: 2, lostCompanies: 0 };
const input = { goals, reason: 'Plan for the new year' };

beforeEach(() => {
  vi.clearAllMocks();
  operator.businessBook.mockResolvedValue(fullBook);
});

describe('saveWhatIfGoals', () => {
  it('saves next month, keeping what is typed for it, as an Owner', async () => {
    operator.businessBook.mockResolvedValue({ ...fullBook, months: [month('2027-01', { bankMinor: 5 })] });
    await saveWhatIfGoals(input);
    expect(operator.platformOperator).toHaveBeenCalledWith('business.money');
    expect(operator.saveBusinessMonth).toHaveBeenCalledExactlyOnceWith({
      month: '2027-01',
      reason: input.reason,
      fields: { costs: null, bankMinor: 5, spend: null, goals },
    });
  });

  it('carries no invented figure into the month', async () => {
    operator.businessBook.mockResolvedValue({
      ...fullBook,
      months: [month('2027-01', { bankMinor: 5, example: true })],
    });
    await saveWhatIfGoals(input);
    expect(operator.saveBusinessMonth.mock.calls[0]?.[0].fields.bankMinor).toBeNull();
  });

  // SAFETY: mutation check: removed platformOperator('business.money'), and removed notInPilot() -> this test failed both times
  it('saves nothing when refused, in the pilot, or with fields it does not take', async () => {
    operator.platformOperator.mockRejectedValueOnce(new Error('403'));
    await expect(saveWhatIfGoals(input)).rejects.toThrow('403');
    operator.notInPilot.mockImplementationOnce(() => {
      throw new Error('404');
    });
    await expect(saveWhatIfGoals(input)).rejects.toThrow('404');
    await expect(saveWhatIfGoals({ ...input, month: '2020-01' })).rejects.toThrow();
    expect(operator.saveBusinessMonth).not.toHaveBeenCalled();
  });
});
