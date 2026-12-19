import type { CatalogueEditorView } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { hubCounts, LIST_START, listPage, pageNumbers, tablesModel } from './masterData.ts';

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

  it('counts each hub card, leaving archived entries out', () => {
    const model = tablesModel({ published, draft: null });
    const [first, ...rest] = model.jobTypeEntries;
    if (!first) throw new Error('no job types');
    const counts = hubCounts({ ...model, jobTypeEntries: [{ ...first, status: 'archived' }, ...rest] }, 5);
    expect(counts).toEqual({
      'job-types': 9,
      competencies: 0,
      skills: 0,
      'industry-packs': 8,
      kitCompetencies: model.packs.reduce((n, p) => n + p.competencies.length, 0),
      regions: 3,
      evaluations: 5,
    });
  });
});

describe('a list page (AIV-P1-683)', () => {
  const rows = Array.from({ length: 23 }, (_, i) => ({
    name: `Skill ${i + 1}`,
    category: i % 2 ? 'tool' : 'method',
    status: i === 0 ? ('archived' as const) : i === 1 ? ('deprecated' as const) : ('live' as const),
  }));
  const text = (r: (typeof rows)[number]) => r.name;

  it('shows ten rows a page and says which', () => {
    expect(listPage(rows, LIST_START, text)).toMatchObject({ total: 23, page: 1, pageCount: 3, from: 1, to: 10 });
    const last = listPage(rows, { ...LIST_START, page: 3 }, text);
    expect(last.rows.map((r) => r.name)).toEqual(['Skill 21', 'Skill 22', 'Skill 23']);
    expect(last).toMatchObject({ from: 21, to: 23 });
    // A page past the last (after a filter shrank the list) shows the last one.
    expect(listPage(rows, { ...LIST_START, page: 9 }, text).page).toBe(3);
  });

  it('searches without case, and filters by state and by the list’s own filter', () => {
    expect(listPage(rows, { ...LIST_START, query: '  skill 2' }, text).total).toBe(5);
    expect(listPage(rows, { ...LIST_START, status: 'archived' }, text).rows.map((r) => r.name)).toEqual(['Skill 1']);
    // Live is the published state.
    expect(listPage(rows, { ...LIST_START, status: 'published' }, text).total).toBe(21);
    // SAFETY: mutation check: dropped the inactive branch of matchesStatus -> this line failed (0 rows)
    // Inactive is deprecated or archived (the ticket's Gherkin).
    expect(listPage(rows, { ...LIST_START, status: 'inactive' }, text).rows.map((r) => r.name)).toEqual([
      'Skill 1',
      'Skill 2',
    ]);
    expect(listPage(rows, { ...LIST_START, extra: 'tool' }, text, (r) => r.category).total).toBe(11);
  });

  it('says nothing matches with no rows and no range', () => {
    expect(listPage(rows, { ...LIST_START, query: 'nothing' }, text)).toMatchObject({
      rows: [],
      total: 0,
      page: 1,
      pageCount: 1,
      from: 0,
      to: 0,
    });
  });

  it('shows every page up to seven, then the ends and the current page’s neighbours with gaps', () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageNumbers(1, 12)).toEqual([1, 2, null, 12]);
    expect(pageNumbers(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
    expect(pageNumbers(12, 12)).toEqual([1, null, 11, 12]);
    expect(pageNumbers(3, 12)).toEqual([1, 2, 3, 4, null, 12]);
  });
});
