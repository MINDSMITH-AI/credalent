// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { tablesModel } from '../domain/masterData.ts';
import type { EditorViewModel } from '../domain/catalogueEditor.ts';
import { EvalRuns, MasterDataSectionView, Overview } from './MasterData.tsx';

// AIV-P2-135: the master data overview and the past eval runs. Synthetic people only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const published = {
  ...CATALOGUE_V1,
  packs: CATALOGUE_V1.packs.map((p) => ({
    ...p,
    competencies: p.competencies.map((c, position) => ({ ...c, position })),
    hints: p.hints.map((h, position) => ({ ...h, position })),
  })),
} as CatalogueEditorView['published'];

describe('master data', () => {
  it('lists each master data table with a link and its count', () => {
    show(<Overview draft={tablesModel({ published, draft: null })} evalRuns={5} />);
    expect(screen.getByRole('link', { name: 'Job types' }).getAttribute('href')).toBe('/ops/master-data/job-types');
    expect(screen.getByRole('row', { name: /Industry kits 8 / })).toBeTruthy();
    expect(screen.getByRole('row', { name: /Evaluations 5 / })).toBeTruthy();
    // AIV-P1-568: the Regions list changes a region's or a hint's state.
    expect(screen.getByRole('link', { name: 'Regions' }).getAttribute('href')).toBe('/ops/master-data/regions');
  });

  // AIV-P1-558: the Skills tab shows its table and the review queue link, with the count waiting.
  it('the Skills section lists the skills and links to the review queue', () => {
    const draft = tablesModel({ published, draft: null });
    const skill = {
      key: 'vector_search',
      name: 'Vector search',
      category: 'technical' as const,
      description: 'Finding items by the closeness of their embeddings.',
      levels: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' },
      aliases: [],
      links: [],
      status: 'live' as const,
    };
    const view = { draft, onChangeState: vi.fn() } as unknown as EditorViewModel;
    show(
      <MasterDataSectionView
        section={{ name: 'skills' }}
        draft={{ ...draft, skillEntries: [skill] }}
        view={view}
        pendingSkills={3}
      />,
    );
    expect(screen.getByRole('table', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('row', { name: /Vector search/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review queue (3 waiting)' })).toBeTruthy();
  });

  it('shows past eval runs read-only, a discarded draft by name', () => {
    show(
      <EvalRuns
        runs={[
          {
            id: 'a',
            version: null,
            status: 'failed',
            requestedBy: 'x',
            requesterName: 'Theo Platform',
            requestedAt: new Date('2026-12-07T08:00:00Z'),
            tokens: 1200,
          },
        ]}
      />,
    );
    const row = screen.getByRole('row', { name: /Theo Platform/ });
    expect(row.textContent).toContain('Discarded draft');
    expect(row.textContent).toContain('Eval failed');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
