import { beforeEach, describe, expect, it, vi } from 'vitest';
import FeatureMasterPage from './page.tsx';

// AIV-P5-039: the page is for operators (the pilot's 404 is tested with operator.ts). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const listFeatureMaster = vi.fn(async () => []);

const listPlans = vi.fn(async () => []);
const countWorkspacesPerFeature = vi.fn(async () => ({}));

vi.mock('@/server/operator', () => ({
  listPlans: () => listPlans(),
  countWorkspacesPerFeature: () => countWorkspacesPerFeature(),
  platformOperator: () => operator(),
  listFeatureMaster: () => listFeatureMaster(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the feature master page (server)', () => {
  it('lists the master for an operator', async () => {
    await FeatureMasterPage();
    expect(listFeatureMaster).toHaveBeenCalledOnce();
    expect(listPlans).toHaveBeenCalledOnce();
    expect(countWorkspacesPerFeature).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the master was read)
  it('a non-operator is refused before anything is read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(FeatureMasterPage()).rejects.toThrow('403');
    expect(listFeatureMaster).not.toHaveBeenCalled();
    expect(listPlans).not.toHaveBeenCalled();
    expect(countWorkspacesPerFeature).not.toHaveBeenCalled();
  });
});
