import { Children, isValidElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelChangeClient } from './ModelChangeClient.tsx';
import QualityPage from './page.tsx';

// AIV-P1-741: the page is for operators only (the 403 page itself is tested with operator.ts and the layout).
const operator = vi.fn<() => Promise<{ userId: string; role: string }>>();
const qualityReads = vi.fn(async () => []);
const evalSummary = vi.fn(() => ({}));
const alertLines = vi.fn(async () => ({ agreementMin: 70, overridesMax: 25, disputesMax: 2 }));
const listModelChanges = vi.fn<() => Promise<object[]>>(async () => []);

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  qualityReads: () => qualityReads(),
  alertLines: () => alertLines(),
  listModelChanges: () => listModelChanges(),
}));
vi.mock('@credalent/ai', () => ({
  MAP_TO_COMPETENCY_VERSION: 'evidence.mapToCompetency@8',
  RELEASED_TEMPLATE_VERSIONS: ['jobs.detectDomain@3'],
}));
vi.mock('@credalent/ai/eval-summary', () => ({ evalSummary: () => evalSummary() }));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001', role: 'owner' });
});

/** What the page hands the model change log, read off the tree it returns. */
function logProps(node: ReactNode): unknown {
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  if (node.type === ModelChangeClient) return node.props;
  return Children.toArray(node.props.children)
    .map(logProps)
    .find((found) => found !== undefined);
}

describe('the Scoring quality page (server)', () => {
  // SAFETY: mutation check: passed `entries={[]}`, then `canWrite={false}`, from the page -> this test failed
  it.each([
    ['owner', true],
    ['view_only', false],
  ] as const)('gives the change log its entries and released versions; %s may write: %s', async (role, canWrite) => {
    operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001', role });
    const entries = [{ id: 'e1', version: '2026.11' }];
    listModelChanges.mockResolvedValue(entries);
    expect(logProps(await QualityPage())).toEqual({ entries, released: ['jobs.detectDomain@3'], canWrite });
  });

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
