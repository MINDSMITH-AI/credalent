// Master data's lists (the catalogue of ADR-013, as operators see it). Pure (ADR-003).
import type { CatalogueEditorView, CatalogueUse, EvalRunRecord } from '@credalent/jobs';
import { draftModel, stateOfStatus, type DraftModel, type EntryStatus } from './catalogueEditor.ts';
import type { EntryState } from '@credalent/jobs';

export const MASTER_DATA = [
  'job-types',
  'competencies',
  'families',
  'industry-packs',
  'skills',
  'evaluations',
] as const;
export type MasterDataList = (typeof MASTER_DATA)[number];
/** The hub's cards, in reading order (owner's hub mockup, AIV-P1-683). */
export const HUB_CARDS = [
  'job-types',
  'competencies',
  'skills',
  'industry-packs',
  'features',
  'countries',
  'evaluations',
] as const;
export type HubCard = (typeof HUB_CARDS)[number];
/** The master data that billing owns, kept at its own address: an Owner's, and not there while the pilot runs. */
export const BILLING_LISTS = { features: '/ops/billing/features', countries: '/ops/billing/countries' } as const;
export type BillingCounts = Record<keyof typeof BILLING_LISTS, number>;

export type MasterDataSection = { name: 'overview' } | { name: MasterDataList } | { name: 'pack'; key: string };

/** A past eval run as the evaluations table shows it. */
export type EvalRunRow = EvalRunRecord & { requesterName: string | null };

export const masterDataHref = (list: MasterDataList) => `/ops/master-data/${list}` as const;
export const hubHref = (card: HubCard) =>
  card === 'features' || card === 'countries' ? BILLING_LISTS[card] : masterDataHref(card);
export const packHref = (key: string) => `/ops/master-data/industry-packs/${key}` as const;
// The record forms (AIV-P1-568): a page each, never a dialog.
export const packEditHref = (key: string) => `${packHref(key)}/edit` as const;
export const packNewHref = `${masterDataHref('industry-packs')}/new` as const;
export const jobTypeNewHref = `${masterDataHref('job-types')}/new` as const;
export const jobTypeEditHref = (key: string) => `${masterDataHref('job-types')}/${key}/edit` as const;
export const skillNewHref = `${masterDataHref('skills')}/new` as const;
export const skillEditHref = (key: string) => `${masterDataHref('skills')}/${key}/edit` as const;
/** The review queue of proposed skills (AIV-P1-558), and the Add skill form opened to approve one of them. */
export const skillReviewHref = `${masterDataHref('skills')}/review` as const;
export const skillApproveHref = (proposalId: string) => `${skillNewHref}?proposal=${proposalId}` as const;
export const competencyNewHref = (packKey: string) => `${packHref(packKey)}/competencies/new` as const;
export const competencyEditHref = (packKey: string, position: number) =>
  `${packHref(packKey)}/competencies/${position}/edit` as const;
/** A platform competency's pages (AIV-P1-683). */
export const platformCompetencyNewHref = `${masterDataHref('competencies')}/new` as const;
export const platformCompetencyEditHref = (key: string) => `${masterDataHref('competencies')}/${key}/edit` as const;

/** What every page shows: the live (published) version. A save is live at once, so there is no draft to show. */
export function tablesModel({ published }: CatalogueEditorView, usage?: CatalogueUse | null, asks = false): DraftModel {
  const shown = { ...published, revision: 0, revisedBy: null, revisedAt: new Date(0) };
  // draftModel returns null only with no draft, and `shown` is always one.
  return { ...(draftModel({ published, draft: shown }, usage ?? null) as DraftModel), asks };
}

const live = (rows: readonly { status: string }[]) => rows.filter((r) => r.status !== 'archived').length;

/** Each hub card's count: entries not archived; for industry kits also their competencies; eval runs as they are. */
export function hubCounts({ jobTypeEntries, competencyEntries, packs, skillEntries }: DraftModel, evalRuns: number) {
  const livePacks = packs.filter((p) => p.status !== 'archived');
  return {
    'job-types': live(jobTypeEntries),
    competencies: live(competencyEntries),
    skills: live(skillEntries),
    'industry-packs': livePacks.length,
    kitCompetencies: livePacks.reduce((n, p) => n + live(p.competencies), 0),
    evaluations: evalRuns,
  };
}
export type HubCounts = ReturnType<typeof hubCounts> & Partial<BillingCounts>;

/** Rows a list page shows at once: 10, as every list (DESIGN.md "List pages", AIV-P1-760). */
export const PAGE_SIZE = 10;
/** A list page's search, status filter, list-specific filter (Skills: category; '' is all) and page. */
export type ListState = { query: string; status: StatusFilter | ''; extra: string; page: number };
export const LIST_START: ListState = { query: '', status: '', extra: '', page: 1 };
/** The status filter's choices: the lifecycle states in order, and Inactive (deprecated or archived, the ticket's word). */
export const STATUS_FILTERS = ['published', 'draft', 'inactive', 'deprecated', 'archived'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
const matchesStatus = (state: EntryState, filter: StatusFilter | '') =>
  !filter || state === filter || (filter === 'inactive' && (state === 'deprecated' || state === 'archived'));

export type ListPage<Row> = { rows: Row[]; total: number; page: number; pageCount: number; from: number; to: number };

/**
 * One page of a list after its filters: search over `text(row)` (case-insensitive), the lifecycle state and the extra
 * filter on `extra(row)`. A page past the last shows the last.
 */
export function listPage<Row extends { status: EntryStatus }>(
  rows: readonly Row[],
  { query, status, extra, page }: ListState,
  text: (row: Row) => string,
  extraOf: (row: Row) => string = () => '',
): ListPage<Row> {
  const q = query.trim().toLowerCase();
  const kept = rows.filter(
    (row) =>
      matchesStatus(stateOfStatus(row.status), status) &&
      (!extra || extraOf(row) === extra) &&
      (!q || text(row).toLowerCase().includes(q)),
  );
  const pageCount = Math.max(1, Math.ceil(kept.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pageCount);
  const start = (current - 1) * PAGE_SIZE;
  const shown = kept.slice(start, start + PAGE_SIZE);
  return {
    rows: shown,
    total: kept.length,
    page: current,
    pageCount,
    from: shown.length ? start + 1 : 0,
    to: start + shown.length,
  };
}

/** A list page's view model: the shown page, its filters and their handlers (hooks/useMasterListController.ts). */
export type MasterListModel<Row> = ListPage<Row> &
  Omit<ListState, 'page'> & {
    /** A new search or filter starts again at page 1. */
    onFilter: (patch: Partial<Omit<ListState, 'page'>>) => void;
    onPage: (page: number) => void;
  };
