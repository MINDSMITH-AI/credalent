// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { tablesModel } from '../domain/masterData.ts';
import { EvalRuns, Overview } from './MasterData.tsx';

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
