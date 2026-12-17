import type { CatalogueEditorView } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { overviewRows, tablesModel } from './masterData.ts';

const published = {
  ...CATALOGUE_V1,
  packs: CATALOGUE_V1.packs.map((p) => ({
    ...p,
    competencies: p.competencies.map((c, position) => ({ ...c, position })),
    hints: p.hints.map((h, position) => ({ ...h, position })),
  })),
} as CatalogueEditorView['published'];

describe('master data', () => {
  it('shows the published version, whatever draft is left over', () => {
    const model = tablesModel({ published, draft: null });
    expect(model.version).toBe(published.version);
    expect(model.changes).toEqual([]);
    expect(model.packs.every((p) => p.status === 'live')).toBe(true);
  });

  it('counts each list and the pack list’s sub-items, leaving archived ones out', () => {
    const model = tablesModel({ published, draft: null });
    const [first, ...rest] = model.jobTypeEntries;
    if (!first) throw new Error('no job types');
    const rows = overviewRows({ ...model, jobTypeEntries: [{ ...first, status: 'archived' }, ...rest] }, 5);
    expect(rows.map((r) => [r.list, r.entries])).toEqual([
      ['job-types', 9],
      ['industry-packs', 8],
      ['skills', 0],
      ['regions', 3],
      ['evaluations', 5],
    ]);
    expect(rows[1]?.subItems?.competencies).toBe(model.packs.reduce((n, p) => n + p.competencies.length, 0));
  });
});
