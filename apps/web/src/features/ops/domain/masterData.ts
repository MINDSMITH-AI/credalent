// Master data's lists (the catalogue of ADR-013, as operators see it). Pure (ADR-003).
import type { CatalogueEditorView, CatalogueUse, EvalRunRecord } from '@credalent/jobs';
import { draftModel, type DraftModel } from './catalogueEditor.ts';

export const MASTER_DATA = ['job-types', 'families', 'industry-packs', 'skills', 'regions', 'evaluations'] as const;
export type MasterDataList = (typeof MASTER_DATA)[number];

export type MasterDataSection = { name: 'overview' } | { name: MasterDataList } | { name: 'pack'; key: string };

/** A past eval run as the evaluations table shows it. */
export type EvalRunRow = EvalRunRecord & { requesterName: string | null };

export const masterDataHref = (list: MasterDataList) => `/ops/master-data/${list}` as const;
export const packHref = (key: string) => `/ops/master-data/industry-packs/${key}` as const;
// The record forms (AIV-P1-568): a page each, never a dialog.
export const packEditHref = (key: string) => `${packHref(key)}/edit` as const;
export const jobTypeEditHref = (key: string) => `${masterDataHref('job-types')}/${key}/edit` as const;
export const skillNewHref = `${masterDataHref('skills')}/new` as const;
export const skillEditHref = (key: string) => `${masterDataHref('skills')}/${key}/edit` as const;
/** The review queue of proposed skills (AIV-P1-558), and the Add skill form opened to approve one of them. */
export const skillReviewHref = `${masterDataHref('skills')}/review` as const;
export const skillApproveHref = (proposalId: string) => `${skillNewHref}?proposal=${proposalId}` as const;
export const competencyNewHref = (packKey: string) => `${packHref(packKey)}/competencies/new` as const;
export const competencyEditHref = (packKey: string, position: number) =>
  `${packHref(packKey)}/competencies/${position}/edit` as const;

/** What every page shows: the live (published) version. A save is live at once, so there is no draft to show. */
export function tablesModel({ published }: CatalogueEditorView, usage?: CatalogueUse | null): DraftModel {
  const shown = { ...published, revision: 0, revisedBy: null, revisedAt: new Date(0) };
  // draftModel returns null only with no draft, and `shown` is always one.
  return draftModel({ published, draft: shown }, usage ?? null) as DraftModel;
}

const live = (rows: readonly { status: string }[]) => rows.filter((r) => r.status !== 'archived').length;

/** The overview's rows: entries not archived in each list, and the pack list's sub-items. */
export function overviewRows({ jobTypeEntries, packs, regionEntries, skillEntries }: DraftModel, evalRuns: number) {
  const livePacks = packs.filter((p) => p.status !== 'archived');
  return [
    { list: 'job-types' as const, entries: live(jobTypeEntries), subItems: null },
    {
      list: 'industry-packs' as const,
      entries: livePacks.length,
      subItems: {
        competencies: livePacks.reduce((n, p) => n + live(p.competencies), 0),
      },
    },
    { list: 'skills' as const, entries: live(skillEntries), subItems: null },
    { list: 'regions' as const, entries: live(regionEntries), subItems: null },
    { list: 'evaluations' as const, entries: evalRuns, subItems: null },
  ];
}
