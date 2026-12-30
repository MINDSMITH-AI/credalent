import { beforeEach, describe, expect, it, vi } from 'vitest';
import EditPlanPage from './[planId]/edit/page.tsx';
import NewPlanPage from './new/page.tsx';
import PlansPage from './page.tsx';

// AIV-P5-027: the pages are for operators (the pilot's 404 is tested with operator.ts and the layout). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const listPlans = vi.fn(async (): Promise<{ id: string; status: string; everOnSale?: boolean }[]> => []);
const listDeletedPlans = vi.fn(async () => []);
const listFeatureMaster = vi.fn(async () => []);

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  listPlans: () => listPlans(),
  listDeletedPlans: () => listDeletedPlans(),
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

const edit = (planId: string) => EditPlanPage({ params: Promise.resolve({ planId }) });

describe('the edit page (server, AIV-P5-077)', () => {
  beforeEach(() =>
    listPlans.mockResolvedValue([
      { id: 'draft', status: 'draft' },
      { id: 'sold', status: 'on_sale' },
      { id: 'restored', status: 'draft', everOnSale: true },
    ]),
  );

  // SAFETY: mutation check: removed the status test from the edit page -> this test failed (the plan on sale opened)
  it('opens a draft, and is not found for a plan on sale or one that does not exist', async () => {
    await expect(edit('draft')).resolves.toBeTruthy();
    await expect(edit('sold')).rejects.toThrow('404');
    await expect(edit('gone')).rejects.toThrow('404');
    // AIV-P2-240: a plan that was on sale is a draft again only because it was restored.
    await expect(edit('restored')).rejects.toThrow('404');
  });

  it('refuses a non-operator before the plans are read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(edit('draft')).rejects.toThrow('403');
    expect(listPlans).not.toHaveBeenCalled();
  });
});
