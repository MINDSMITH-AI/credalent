import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiCost, AiFilters, AiQuality } from '@/features/ops/components/AiReport.tsx';
import { AiSectionErrorClient } from './AiSectionErrorClient.tsx';
import AiPage from './page.tsx';

// AIV-P2-253: the page's wiring: the policy first, the address read safely, and one failed read leaving the other
// sections. The figures are features/ops/domain/ai.test.ts; the drawing is AiReport.test.tsx. Synthetic ids only.
const MERIDIAN = '0190d4a2-0000-7000-8000-0000000000a1';
const operator = vi.fn<() => Promise<{ userId: string; role: string }>>();
const aiWorkspaces = vi.fn(async () => [{ id: MERIDIAN, name: 'Meridian Talent' }]);
const aiQualityReads = vi.fn(async (_period: { since: Date; before: Date }) => [] as object[]);
const aiCostReads = vi.fn(async (_period: { since: Date; before: Date }) => [] as object[]);
const releaseReads = vi.fn(async () => [] as object[]);
const warn = vi.fn();

vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  aiWorkspaces: () => aiWorkspaces(),
  aiQualityReads: (period: { since: Date; before: Date }) => aiQualityReads(period),
  aiCostReads: (period: { since: Date; before: Date }) => aiCostReads(period),
  releaseReads: () => releaseReads(),
}));
vi.mock('@credalent/observability', () => ({ log: { warn: (...args: unknown[]) => warn(...args) } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date('2027-01-05T10:00:00Z'), toFake: ['Date'] });
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001', role: 'quality' });
  // A read one test made fail reads again in the next.
  for (const read of [aiQualityReads, aiCostReads, releaseReads]) read.mockResolvedValue([]);
});

const open = (params: Record<string, string | string[]> = {}) =>
  AiPage({ searchParams: Promise.resolve(params) } as Parameters<typeof AiPage>[0]);

/** Every element of the tree the page returns, the async sections resolved. */
async function elements(node: ReactNode): Promise<ReactElement<Record<string, unknown>>[]> {
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const { type, props } = node;
  // The page's own async sections (QualitySection and the others) are plain functions here: run them.
  if (typeof type === 'function' && type.name.endsWith('Section'))
    return elements(await (type as (p: object) => Promise<ReactNode>)(props));
  const children = await Promise.all(Children.toArray(props['children'] as ReactNode).map(elements));
  return [node, ...children.flat()];
}
const propsOf = async (page: ReactNode, type: unknown) => (await elements(page)).find((e) => e.type === type)?.props;

describe('the AI quality and cost page (server)', () => {
  // SAFETY: mutation check: removed `await platformOperator('quality.view')` from the page -> this test failed
  it('Scenario: Who may open it: a person the policy refuses is refused before anything is read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(open()).rejects.toThrow('403');
    for (const read of [aiWorkspaces, aiQualityReads, aiCostReads, releaseReads]) expect(read).not.toHaveBeenCalled();
  });

  it('Scenario: The page opens on the last 30 days for all workspaces', async () => {
    const page = await open();
    expect(await propsOf(page, AiFilters)).toMatchObject({
      address: { days: 30, workspaceId: null },
      period: { from: '2026-12-07', to: '2027-01-05' },
    });
    expect(aiQualityReads.mock.calls[0]?.[0].since.toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(aiCostReads.mock.calls[0]?.[0].before.toISOString()).toBe('2026-11-07T00:00:00.000Z');
  });

  it.each([
    [
      { days: '7', workspace: MERIDIAN },
      { days: 7, workspaceId: MERIDIAN },
    ],
    // Scenario Outline: An address that is not valid.
    [{ days: '12' }, { days: 30, workspaceId: null }],
    [{ workspace: 'not-a-workspace' }, { days: 30, workspaceId: null }],
    [{ days: ['90', '7'] }, { days: 90, workspaceId: null }],
  ])('reads the address %j as %j', async (params, address) => {
    expect(await propsOf(await open(params), AiFilters)).toMatchObject({ address });
  });

  // SAFETY: mutation check: awaited the three reads together in the page (no `settled`) -> this test failed (the page threw)
  it('Scenario: Loading, and one section that fails: the cost section says so, the others are shown, and the log holds the error type alone', async () => {
    aiCostReads.mockRejectedValue(new Error('select from workspaces.ai_call_day: Meridian Talent'));
    const all = await elements(await open());
    expect(all.filter((e) => e.type === AiSectionErrorClient).map((e) => e.props)).toEqual([{ section: 'cost' }]);
    expect(all.some((e) => e.type === AiQuality)).toBe(true);
    expect(all.some((e) => e.type === AiCost)).toBe(false);
    expect(warn.mock.calls).toEqual([
      [{ area: 'ops', section: 'cost', 'error.type': 'Error' }, 'ai section unavailable'],
    ]);
  });

  it('a failed release read leaves the quality section, with its release figures not yet available', async () => {
    releaseReads.mockRejectedValue(new Error('down'));
    const all = await elements(await open());
    expect(all.filter((e) => e.type === AiSectionErrorClient).map((e) => e.props)).toEqual([{ section: 'releases' }]);
    expect((await propsOf(await open(), AiQuality)) as object).toMatchObject({
      view: { overridden: { rate: { kind: 'none' } }, moved: { rate: { kind: 'none' } } },
    });
  });
});
