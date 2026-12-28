import { beforeEach, describe, expect, it, vi } from 'vitest';
import QualityPage from './page.tsx';

// AIV-P1-741: the page is for operators only (the 403 page itself is tested with operator.ts and the layout).
const operator = vi.fn<() => Promise<{ userId: string; role: string }>>();
const qualityReads = vi.fn(async () => []);
const evalSummary = vi.fn(() => ({}));
const listModelChanges = vi.fn(async () => []);

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  qualityReads: () => qualityReads(),
  listModelChanges: () => listModelChanges(),
}));
vi.mock('@credalent/ai', () => ({ RELEASED_TEMPLATE_VERSIONS: [] }));
vi.mock('@credalent/ai/eval-summary', () => ({ evalSummary: () => evalSummary() }));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001', role: 'owner' });
});

describe('the Scoring quality page (server)', () => {
  it('reads the eval summary for an operator', async () => {
    await QualityPage();
    expect(evalSummary).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the page rendered)
  it('a non-operator is refused before anything is read or drawn', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(QualityPage()).rejects.toThrow('403');
    expect(qualityReads).not.toHaveBeenCalled();
    expect(listModelChanges).not.toHaveBeenCalled();
    expect(evalSummary).not.toHaveBeenCalled();
  });
});
