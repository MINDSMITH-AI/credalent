import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-568 Scenario: Only operators reach the forms: a workspace admin opening a record form page, or its metadata, is
// refused with 403 before the catalogue is read. Submitting directly is the same guard on each action (editCatalogue.test.ts).
const operator = vi.fn<() => Promise<{ userId: string }>>();
const catalogueEditorView = vi.fn(async () => ({ published: {}, draft: null }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  catalogueEditorView: () => catalogueEditorView(),
  catalogueUsage: async () => undefined,
  pendingSkillProposals: async () => [],
}));
vi.mock('./RecordFormClients.tsx', () => ({}));

const PARAMS = { key: 'telecom', position: '0' };
const pages = {
  'the hub': () => import('./page.tsx'),
  'skills/review': () => import('./skills/review/page.tsx'),
  'industry-packs/new': () => import('./industry-packs/new/page.tsx'),
  'industry-packs/[key]/edit': () => import('./industry-packs/[key]/edit/page.tsx'),
  'job-types/new': () => import('./job-types/new/page.tsx'),
  'job-types/[key]/edit': () => import('./job-types/[key]/edit/page.tsx'),
  'competencies/new': () => import('./industry-packs/[key]/competencies/new/page.tsx'),
  'competencies/[position]/edit': () => import('./industry-packs/[key]/competencies/[position]/edit/page.tsx'),
  'platform competencies/new': () => import('./competencies/new/page.tsx'),
  'platform competencies/[key]/edit': () => import('./competencies/[key]/edit/page.tsx'),
  'skills/new': () => import('./skills/new/page.tsx'),
  'skills/[key]/edit': () => import('./skills/[key]/edit/page.tsx'),
};

describe('Scenario: Only operators reach the forms', () => {
  beforeEach(() => {
    operator.mockReset();
    catalogueEditorView.mockClear();
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
  });

  // SAFETY: mutation check: removed `await platformOperator()` from industry-packs/new/page.tsx and from recordModel -> its case failed
  // SAFETY: mutation check: removed `await platformOperator()` from the master data hub page -> "the hub" case failed
  it.each(Object.entries(pages))('%s is refused with 403 before the catalogue is read', async (_name, load) => {
    const page = await load();
    const props = { params: Promise.resolve(PARAMS), searchParams: Promise.resolve({}) } as never;
    await expect((page.default as (p: never) => Promise<unknown>)(props)).rejects.toThrow('403');
    await expect((page.generateMetadata as () => Promise<unknown>)()).rejects.toThrow('403');
    expect(catalogueEditorView).not.toHaveBeenCalled();
  });
});
