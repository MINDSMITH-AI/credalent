import type { ElsewhereOutcome, LeftOutReason, StopReason } from '@credalent/assessment';
import type { ScoreFigures } from './score.ts';

// "Add from your candidates" (AIV-P2-153): the match list of a job, as the page draws it. Pure.

export type MatchCited = {
  text: string;
  source: string;
  /** Where the source opens: an outside link or the file's own route; null when there is nothing to open. */
  href: string | null;
  /** The candidate's own word: counts zero and is never highlighted (AGENTS.md 1.6). */
  claim: boolean;
};

export type MatchRow = {
  personId: string;
  name: string;
  applied: boolean;
  /** Where they stand on the other job whose application arrived last among those with an outcome. */
  elsewhere: { outcome: ElsewhereOutcome; jobTitle: string } | null;
  notAdvanced: boolean;
  inInterview: boolean;
  /** Competencies with backing evidence, of `competencyCount`. */
  evidenced: number;
  competencyCount: number;
  score: ScoreFigures | null;
  cited: MatchCited | null;
  /** The cited item is older than 12 months: said, never scored differently. */
  stale: boolean;
};

export type MatchData = {
  jobId: string;
  jobTitle: string;
  /** A closed job takes nothing new (AIV-P1-478): the list is read, nothing is started or added. */
  open: boolean;
  run: { active: boolean; stopped: StopReason | null } | null;
  eligible: number;
  checked: number;
  waiting: number;
  budgetUsedUp: number;
  couldNotRead: number;
  rows: MatchRow[];
  leftOut: { reason: LeftOutReason; people: { personId: string; name: string }[] }[];
};

export type Shown = { notAdvanced: boolean; inInterview: boolean };

/** A person held back for two reasons needs both switches on. Low scores are never held back. */
export const visibleRows = (rows: readonly MatchRow[], shown: Shown) =>
  rows.filter((r) => (shown.notAdvanced || !r.notAdvanced) && (shown.inInterview || !r.inInterview));

export const PAGE_SIZE = 10;

const YEAR_MS = 365 * 24 * 60 * 60_000;
export const isStale = (capturedAt: Date, now: Date) => now.getTime() - capturedAt.getTime() > YEAR_MS;

export type AddPreviewState = {
  /** Who was asked for, so a failed preview can be tried again. */
  personIds: readonly string[];
  /** Null while the preview is read, or when reading it failed. */
  people: { personId: string; name: string }[] | null;
  notAddable: number;
  batchId: string;
  confirmed: boolean;
  failed: boolean;
};

/** What the list's controller gives the page. */
export type MatchesView = {
  /** This page's rows, of `total` shown. */
  rows: MatchRow[];
  total: number;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  shown: Shown;
  onShown: (shown: Shown) => void;
  selectedIds: readonly string[];
  onSelectedIdsChange: (ids: string[]) => void;
  /** People are left to check and nothing is running. */
  canCheckRest: boolean;
  onCheckRest: () => Promise<void>;
  startFailed: boolean;
  preview: AddPreviewState | null;
  done: { added: number; notAdded: number } | null;
  onAdd: (personIds: readonly string[]) => Promise<void>;
  onCancelAdd: () => void;
  onConfirmedChange: (confirmed: boolean) => void;
  onConfirmAdd: () => Promise<false | undefined>;
};
