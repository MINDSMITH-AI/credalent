import { beforeEach, describe, expect, it, vi } from 'vitest';
import NewPlanPage from './new/page.tsx';
import PlansPage from './page.tsx';

// AIV-P5-027: the pages are for operators (the pilot's 404 is tested with operator.ts and the layout). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const listPlans = vi.fn(async () => []);
const listFeatureMaster = vi.fn(async () => []);

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  listPlans: () => listPlans(),
  listFeatureMaster: () => listFeatureMaster(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the plans pages (server)', () => {
  it('lists the plans and the feature master (for the comparison table) for an operator', async () => {
    await PlansPage();
    expect(listPlans).toHaveBeenCalledOnce();
    expect(listFeatureMaster).toHaveBeenCalledOnce();
  });

  it('reads the feature master for the create form', async () => {
    await NewPlanPage();
    expect(listFeatureMaster).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the plans were read)
  it('a non-operator is refused before the plans are read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(PlansPage()).rejects.toThrow('403');
    expect(listPlans).not.toHaveBeenCalled();
    expect(listFeatureMaster).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the create page -> this test failed (resolved)
  it('a non-operator is refused on the create page too', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(NewPlanPage()).rejects.toThrow('403');
    expect(listFeatureMaster).not.toHaveBeenCalled();
  });
});
