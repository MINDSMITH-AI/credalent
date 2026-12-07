// Master data's lists (the catalogue of ADR-013, as operators see it). Pure (ADR-003).
import type { CatalogueEditorView, EvalRunRecord } from '@credalent/jobs';
import { draftModel, type DraftModel } from './catalogueEditor.ts';

export const MASTER_DATA = ['job-types', 'industry-packs', 'regions', 'evaluations'] as const;
export type MasterDataList = (typeof MASTER_DATA)[number];

export type MasterDataSection = { name: 'overview' } | { name: MasterDataList } | { name: 'pack'; key: string };

/** A past eval run as the evaluations table shows it. */
export type EvalRunRow = EvalRunRecord & { requesterName: string | null };

export const masterDataHref = (list: MasterDataList) => `/ops/master-data/${list}` as const;
export const packHref = (key: string) => `/ops/master-data/industry-packs/${key}` as const;

/** What a page shows: the open draft, or the published version read-only (`editing` false). */
export function tablesModel({ published, draft }: CatalogueEditorView): { editing: boolean; model: DraftModel } {
  const shown = draft ?? { ...published, revision: 0, revisedBy: null, revisedAt: new Date(0) };
  // draftModel returns null only with no draft, and `shown` is always one.
  return { editing: draft !== null, model: draftModel({ published, draft: shown }) as DraftModel };
}

const live = (rows: readonly { status: string }[]) => rows.filter((r) => r.status !== 'retired').length;

/** The overview's rows: entries not retired in each list, and the pack list's sub-items. */
export function overviewRows({ jobTypeEntries, packs, regions }: DraftModel, evalRuns: number) {
  const livePacks = packs.filter((p) => p.status !== 'retired');
  return [
    { list: 'job-types' as const, entries: live(jobTypeEntries), subItems: null },
    {
      list: 'industry-packs' as const,
      entries: livePacks.length,
      subItems: {
        competencies: livePacks.reduce((n, p) => n + live(p.competencies), 0),
        hints: livePacks.reduce((n, p) => n + live(p.hints), 0),
      },
    },
    { list: 'regions' as const, entries: live(regions), subItems: null },
    { list: 'evaluations' as const, entries: evalRuns, subItems: null },
  ];
}
