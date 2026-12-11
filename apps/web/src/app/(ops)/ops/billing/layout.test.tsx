import { beforeEach, describe, expect, it, vi } from 'vitest';
import BillingLayout from './layout.tsx';

// AIV-P5-039: every billing screen is for operators and not found in the pilot. Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const billingConsole = vi.fn<() => Promise<{ userId: string }>>();

vi.mock('@/server/operator', () => ({ platformOperator: () => operator(), billingConsole: () => billingConsole() }));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
  billingConsole.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the billing layout (server)', () => {
  it('shows the page for an operator outside the pilot', async () => {
    expect(await BillingLayout({ children: 'page' })).toBe('page');
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the layout -> this test failed
  it('a non-operator is refused', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(BillingLayout({ children: 'page' })).rejects.toThrow('403');
  });

  // SAFETY: mutation check: removed `await billingConsole()` from the layout -> this test failed
  it('is not found while the pilot runs', async () => {
    billingConsole.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;404'));
    await expect(BillingLayout({ children: 'page' })).rejects.toThrow('404');
  });
});
