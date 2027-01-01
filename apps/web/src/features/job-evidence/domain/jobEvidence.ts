import type { OpenRequestStatus, RequestState, Strength } from '@credalent/evidence';
import type { CvView, readTally } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { EvidenceCard } from '@/features/evidence-profile/domain/evidenceCards.ts';

export type ReadTally = ReturnType<typeof readTally>;

// A job's evidence by competency (AIV-P1-105): plain data for the page and the rules its footer states. Pure. Nothing
// here reads or changes a score: the strength words come from assessment's `evidenceByCompetency`.

/** "Thinnest column … of the top 10": the ranked rows the rule reads. */
export const TOP = 10;

/** One competency of the approved rubric: "LLM systems in production needs 4". */
export type EvidenceColumn = { competencyId: string; name: string; needed: number; weightPercent: number };

/** Where the candidate's open evidence request stands; `none` with no open request ("Not sent" or "Not needed"). */
export type RequestLine =
  | { status: 'none' }
  /**
   * `state`: the one status chip's (AIV-P2-163); `notDelivered`, the email bounced or failed (AIV-P1-497), is counted
   * apart from "waiting".
   */
  | { status: Exclude<OpenRequestStatus['status'], 'closed'>; sentAt: string | null; state: RequestState };

/**
 * One ranked candidate, in ranking order: a strength word per competency id (null: nothing cited), and the request
 * line, absent for a member who may not read requests (hiring owners, `candidate.create`).
 */
export type EvidenceRow = {
  personId: string;
  name: string | null;
  cells: Record<string, Strength | null>;
  /** A backed score of 0: nothing inspected backs any competency yet (AIV-P1-278). */
  nothingBacked: boolean;
  /** Something backed and every mandatory competency at its need: only then is a request "Not needed" (AIV-P1-278). */
  needsMet: boolean;
  /** Hired for this job: nobody left to ask (AIV-P1-799). */
  hired?: true;
  request?: RequestLine;
};

/** An applicant whose CV has no finished read (AIV-P1-705): a state in words, never a score, a rank or a number. */
export type WaitingCv = {
  personId: string;
  name: string | null;
  /** What its file's name says of the job, for an applicant with no name: shown beside "Unnamed applicant". */
  title?: string;
  cv: CvView;
};

/** The page as it is handed to the browser. */
export type JobEvidenceData =
  | { status: 'awaitingRubric'; jobId: string; waiting: WaitingCv[] }
  | {
      status: 'ready';
      jobId: string;
      /** The job's title, which each request's message names; null when the job could not be read. */
      jobTitle: string | null;
      columns: EvidenceColumn[];
      rows: EvidenceRow[];
      requests: boolean;
      /**
       * Whether the gap preview has anyone to list (AIV-P2-119): `ask` someone is below a mandatory competency or
       * skill, `met` everyone assessed meets them, `unassessed` nobody is assessed yet.
       */
      gaps: 'ask' | 'met' | 'unassessed';
      /** "3 of 4 read against the 8 competencies · 1 could not be read" (AIV-P1-468, `readTally`). */
      read: ReadTally;
      /** Newest first; empty when every CV is read. */
      waiting: WaitingCv[];
    };

/** The matrix's own part of the page: the CVs not read yet are drawn apart. */
export type MatrixData = Omit<Extract<JobEvidenceData, { status: 'ready' }>, 'waiting'>;

/** The page's filters over the request line: "Not asked yet", "Asked, waiting", "Replied". */
export type EvidenceFilter = 'all' | 'notAsked' | 'waiting' | 'undelivered' | 'replied';
export const FILTERS: readonly EvidenceFilter[] = ['all', 'notAsked', 'waiting', 'undelivered', 'replied'];

/** A row with the page's two numbers, whole percents of the rubric's weight (computed in the browser, never ranked on). */
export type ScoredRow = EvidenceRow & { covers: number; backed: number; toVerify: number };

export type EvidenceStats = {
  /** Average over the rows; null with none: "not yet available", never an invented 0 (AGENTS.md 1.7). */
  covers: number | null;
  backed: number | null;
  notAsked: number;
  waiting: number;
  /** Of the not-asked, those whose request is drafted but unsent. */
  drafts: number;
  /** Sent, but the email did not arrive (AIV-P1-497). */
  undelivered: number;
  replied: number;
};

/** A row's evidence by competency, read when the row is opened: the profile's own cards. */
export type RowEvidence = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; cards: EvidenceCard[] };

/** The list and panel as their components draw them: one page of the filtered rows, with the filter, search and selection it keeps. */
export type EvidenceMatrixView = Omit<MatrixData, 'rows'> & {
  /** The rows of this page. */
  rows: ScoredRow[];
  /** Every row the filter and search leave, on every page. */
  total: number;
  stats: EvidenceStats;
  filter: EvidenceFilter;
  counts: Record<EvidenceFilter, number>;
  onFilter: (filter: EvidenceFilter) => void;
  query: string;
  onQuery: (query: string) => void;
  sort: EvidenceSort;
  onSort: (sort: EvidenceSort) => void;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** The ticked rows the filter and search leave, on every page, in the table's order: those a request goes to. */
  selectedRows: ScoredRow[];
  onToggleRow: (personId: string) => void;
  /** The header checkbox's scope: the filtered rows not yet asked, on every page (`selectable`). */
  scope: number;
  onToggleScope: () => void;
  onClearSelection: () => void;
  /** The candidate whose evidence the panel shows: the chosen one on this page, else its first row; null with no rows. */
  active: ScoredRow | null;
  /** Moves the panel to a candidate without leaving the list (arrow keys). */
  onActive: (personId: string) => void;
  /** Chooses a candidate and, below tablet width, opens the detail as its own screen. */
  onOpen: (personId: string) => void;
  /** Below tablet width: the detail screen is showing, not the list. */
  detailOpen: boolean;
  onBack: () => void;
  /** What the active candidate's evidence read, once asked for. */
  evidence: RowEvidence | undefined;
  onRetryRow: (personId: string) => void;
  /** Ten or more ranked, each with something backed: "Ready for the next step" (`readyForNext`). */
  topReady: boolean;
  /** Candidates with nothing backed and not yet asked, of every row: "Next: request evidence from N" (AIV-P1-278). */
  unbacked: number;
};

/** Heaviest first, equal weights in the guide's own order: the ranking and the profile order competencies the same way. */
export const columnOrder = (a: { weightPercent: number }, b: typeof a) => b.weightPercent - a.weightPercent;

/**
 * Backed: Supporting or better from work someone can inspect. A claim counts zero (AGENTS.md 1.6), and so does a
 * competency with nothing cited.
 */
const backed = (strength: Strength | null | undefined) =>
  strength === 'strong' || strength === 'medium' || strength === 'supporting';

/** The candidate's request line from the job's open requests: the send time as ISO, for the viewer's time zone. */
export function requestLine(requests: readonly OpenRequestStatus[], candidateId: string): RequestLine {
  const open = requests.find((r) => r.candidateId === candidateId && r.status !== 'closed');
  if (!open || open.status === 'closed') return { status: 'none' };
  return { status: open.status, sentAt: open.sentAt?.toISOString() ?? null, state: open.state };
}

/**
 * The candidates with nothing backed and not yet asked (no request, or one still a draft), in rank order: the next step
 * is to ask them for evidence (AIV-P1-278). Someone already sent a request is waited on, not asked again.
 */
export const nothingBacked = (rows: readonly EvidenceRow[]) =>
  rows.filter(
    (row) =>
      !row.hired &&
      row.nothingBacked &&
      (!row.request || row.request.status === 'none' || row.request.status === 'draft'),
  );

/**
 * Whether a request has something to ask (AIV-P1-466): a competency resting on a claim, or one nothing backs. The
 * evidence module drafts by its items (`openClaims`, then `competencyAsks` for competencies with no item linked), so a
 * row offering "Request evidence" gets a draft, except one whose only unbacked competency rests on an item the page
 * does not count (a contradicted one, or a CV role line): its preview then says there is nothing to request, and the
 * profile shows why. A row with every competency backed offers none.
 */
export const needsRequest = (columns: readonly EvidenceColumn[], row: Pick<EvidenceRow, 'cells'>) =>
  columns.some((c) => skillState(row.cells[c.competencyId]) !== 'supported');

/** "Ready for the next step" (Calibrate's line): ten or more ranked and every one with something backed. */
export const readyForNext = (rows: readonly EvidenceRow[]) =>
  rows.length >= TOP && !rows.some((row) => row.nothingBacked);

/** A row with no open request: "Not needed" only with something backed and every mandatory need met (`needsMet`). */
export const noRequestKey = (row: Pick<EvidenceRow, 'needsMet'>) => (row.needsMet ? 'notNeeded' : 'notRequested');

/** Supported (backed), claimed in the CV (a claim), or not mentioned: the three squares a skill is drawn with. */
export type SkillState = 'supported' | 'claimed' | 'none';
export const skillState = (strength: Strength | null | undefined): SkillState =>
  backed(strength) ? 'supported' : strength === 'claim' ? 'claimed' : 'none';

/**
 * CV covers: the weighted share of skills the CV mentions at all (a claim or better). Backed: the weighted share that
 * is backed; a claim counts zero (AGENTS.md 1.6). To verify: the difference, what is left to ask for. Weights are the
 * rubric's `weightPercent`, divided by their sum so a rubric that does not add to 100 still reads 0 to 100.
 */
export function coverage(columns: readonly EvidenceColumn[], row: Pick<EvidenceRow, 'cells'>) {
  const total = columns.reduce((sum, c) => sum + c.weightPercent, 0);
  const share = (include: (state: SkillState) => boolean) => {
    const weight = columns
      .filter((c) => include(skillState(row.cells[c.competencyId])))
      .reduce((sum, c) => sum + c.weightPercent, 0);
    return total === 0 ? 0 : Math.round((100 * weight) / total);
  };
  const covers = share((state) => state !== 'none');
  const backedShare = share((state) => state === 'supported');
  return { covers, backed: backedShare, toVerify: covers - backedShare };
}

/** Where a row's request stands for the filters: asked and waiting (sent, opened, quiet), replied, or not asked yet. */
export function requestGroup(row: Pick<EvidenceRow, 'request' | 'hired'>): Exclude<EvidenceFilter, 'all'> | null {
  const status = row.request?.status;
  if (!status) return null;
  // SAFETY: mutation check: dropped `hired` here -> person-status.test.ts "every page reads the hire" failed ("notAsked").
  if (status === 'none' || status === 'draft') return row.hired ? null : 'notAsked';
  if (status === 'answered') return 'replied';
  return row.request && 'state' in row.request && row.request.state === 'notDelivered' ? 'undelivered' : 'waiting';
}

/** Every row with its numbers, the biggest gap first; equal gaps keep the ranking's order (stable sort). */
export const byBiggestGap = (columns: readonly EvidenceColumn[], rows: readonly EvidenceRow[]): ScoredRow[] =>
  rows.map((row) => ({ ...row, ...coverage(columns, row) })).toSorted((a, b) => b.toVerify - a.toVerify);

const average = (values: number[]) =>
  values.length === 0 ? null : Math.round((10 * values.reduce((a, b) => a + b, 0)) / values.length) / 10;

export function evidenceStats(rows: readonly ScoredRow[]): EvidenceStats {
  const count = (group: Exclude<EvidenceFilter, 'all'>) => rows.filter((row) => requestGroup(row) === group).length;
  return {
    covers: average(rows.map((r) => r.covers)),
    backed: average(rows.map((r) => r.backed)),
    notAsked: count('notAsked'),
    drafts: rows.filter((row) => row.request?.status === 'draft').length,
    waiting: count('waiting'),
    undelivered: count('undelivered'),
    replied: count('replied'),
  };
}

export const inFilter = (row: EvidenceRow, filter: EvidenceFilter) => filter === 'all' || requestGroup(row) === filter;

/** The table's order: the biggest evidence gap first (`byBiggestGap`), or by name. */
export type EvidenceSort = 'gap' | 'name';
export const SORTS: readonly EvidenceSort[] = ['gap', 'name'];
/** Rows per page of the table. */
export const PAGE_SIZE = 10;

/**
 * The rows a filter, a search and an order leave, from rows already in `byBiggestGap` order. The search matches the
 * name's letters in any case; an unnamed row matches only an empty search.
 */
export function visibleRows(
  rows: readonly ScoredRow[],
  { filter, query, sort }: { filter: EvidenceFilter; query: string; sort: EvidenceSort },
): ScoredRow[] {
  const needle = query.trim().toLocaleLowerCase();
  const shown = rows.filter(
    (row) => inFilter(row, filter) && (needle === '' || (row.name ?? '').toLocaleLowerCase().includes(needle)),
  );
  return sort === 'name' ? shown.toSorted((a, b) => (a.name ?? '').localeCompare(b.name ?? '')) : shown;
}

/**
 * Who may be ticked for a first request: not asked yet (no request, or one still a draft) and with something to ask
 * (`needsRequest`). Anyone already sent one follows its own flow (status, address, reply), so nobody is asked twice.
 */
export const selectable = (columns: readonly EvidenceColumn[], row: EvidenceRow) =>
  requestGroup(row) === 'notAsked' && needsRequest(columns, row);

/**
 * A row's one next step: ask, open its unsent draft, see the request, check the address it bounced from, or read the
 * reply; null for none.
 */
export type NextAction = 'request' | 'viewDraft' | 'viewStatus' | 'checkEmail' | 'reviewReply';
export function nextAction(columns: readonly EvidenceColumn[], row: EvidenceRow): NextAction | null {
  const group = requestGroup(row);
  if (group === 'notAsked') {
    if (!needsRequest(columns, row)) return null;
    return row.request?.status === 'draft' ? 'viewDraft' : 'request';
  }
  if (group === 'undelivered') return 'checkEmail';
  if (group === 'waiting') return 'viewStatus';
  if (group === 'replied') return 'reviewReply';
  return null;
}

/**
 * The header checkbox: it ticks every row of `scope` (the filtered, selectable rows, on every page), or clears them all
 * when each is ticked already. Ticks outside the scope stay as they are.
 */
export function toggleScope(selected: readonly string[], scope: readonly string[]): string[] {
  const all = scope.length > 0 && scope.every((id) => selected.includes(id));
  return all ? selected.filter((id) => !scope.includes(id)) : [...new Set([...selected, ...scope])];
}

/** The three parts of one candidate's CV coverage, in whole percents adding to 100; a claim is "CV only", counted zero in backed. */
export const triSplit = (row: Pick<ScoredRow, 'backed' | 'toVerify' | 'covers'>) => ({
  backed: row.backed,
  cvOnly: row.toVerify,
  unmentioned: 100 - row.covers,
});

/**
 * A candidate's skills as the panel lists them: those still to follow up (not backed), then those backed by work. The
 * follow-up order is job weight times gap, a missing skill's gap being 1 and a claim's 0.5; equal products keep the
 * heaviest-first order of `columns`. It orders a to-do list and is never read as a score.
 * shortcut: the claim's 0.5 is a fixed ordering weight, not a measured quantity; replace it if ranking needs a real gap.
 */
export function skillGroups(columns: readonly EvidenceColumn[], row: Pick<EvidenceRow, 'cells'>) {
  const state = (c: EvidenceColumn) => skillState(row.cells[c.competencyId]);
  const gap = (c: EvidenceColumn) => c.weightPercent * (state(c) === 'none' ? 1 : 0.5);
  return {
    followUp: columns.filter((c) => state(c) !== 'supported').toSorted((a, b) => gap(b) - gap(a)),
    backed: columns.filter((c) => state(c) === 'supported'),
  };
}
