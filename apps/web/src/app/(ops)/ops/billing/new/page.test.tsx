import { beforeEach, describe, expect, it, vi } from 'vitest';
import NewSubscriptionPage from './page.tsx';

// AIV-P5-028: the page is for operators (the pilot's 404 is tested with operator.ts and the layout). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const listPlans = vi.fn(async () => []);
const listFeatures = vi.fn(async () => []);

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  listPlans: () => listPlans(),
  listFeatureMaster: () => listFeatures(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the create a subscription page (server)', () => {
  it('reads the plans for an operator', async () => {
    await NewSubscriptionPage();
    expect(listPlans).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the plans were read)
  it('a non-operator is refused before the plans are read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(NewSubscriptionPage()).rejects.toThrow('403');
    expect(listPlans).not.toHaveBeenCalled();
    expect(listFeatures).not.toHaveBeenCalled();
  });
});
