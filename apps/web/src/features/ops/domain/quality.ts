// "Scoring quality" in the operator console (AIV-P1-127, ADR-012): AI feedback and interview outcomes, counted per
// workspace and summed. Pure: no React, no I/O (ADR-003). Counts and rates only; never a candidate, recruiter, job,
// question or competency. The types mirror the assessment and decisions modules' counts: console code imports no other
// module (architecture rule `ops-metadata-contracts-only`); server/operator.ts hands them over.

import type { AlertLines } from '@credalent/ops';

/** The window the page counts: the last 30 days. */
export const QUALITY_DAYS = 30;
export const qualitySince = (now: Date) => new Date(now.getTime() - QUALITY_DAYS * 86_400_000);

// shortcut: the same floor counts views and decisions, not people: one recruiter's six calibration views pass it, so a
// row can be one person's agreement. Also require a number of distinct people if the owner wants that hidden.
/** Fewer signals than this in a cell read "Too few to show", so a small workspace's one recruiter cannot be inferred. */
// shortcut: the tiles and version totals sum every workspace, so subtracting the rows shown could approximate a hidden
// workspace's count; suppress the complement too if the pilot grows past a handful of workspaces.
export const MIN_CELL = 5;

export const QUALITY_REASONS = [
  'wrong_evidence_cited',
  'missed_evidence',
  'claim_treated_as_evidence',
  'evidence_undervalued',
  'wrong_competency',
  'not_relevant_to_job',
  'unclear',
  'factually_wrong',
  'other',
] as const;
export type QualityReason = (typeof QUALITY_REASONS)[number];

/** One workspace's counts as server/operator.ts reads them from the assessment module. */
export type QualityCounts = {
  feedback: {
    templateVersion: string | null;
    deployment: string | null;
    verdict: 'helpful' | 'not_helpful' | 'corrected';
    reasonCode: QualityReason | null;
    count: number;
  }[];
  outcomes: { outcome: 'confirmed' | 'contradicted' | 'new_evidence'; count: number }[];
};

export type WorkspaceQuality = { id: string; name: string; counts: QualityCounts };

/** One Gulf month's calibration views, from the assessment module (`agreement`: views that say "Agree"). */
export type MonthAgreement = { month: string; views: number; agreed: number };
/** One Gulf month's recorded decisions, from the decisions module (`overridden`: advances against the ranking). */
export type MonthOverrides = { month: string; decisions: number; overridden: number };

/** What server/operator.ts reads of one workspace for the ranking figures: counts per month only (AIV-P5-024). */
export type WorkspaceRanking = { id: string; agreement: MonthAgreement[]; overrides: MonthOverrides[] };

/** The chart's six Gulf months, oldest first and ending at this one, and the instant the first of them began. */
export function qualityMonths(now: Date): { keys: string[]; since: Date } {
  // Asia/Dubai is UTC+4 all year, so a fixed offset is exact.
  const gulf = 4 * 3_600_000;
  const local = new Date(now.getTime() + gulf);
  const first = (back: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - back, 1);
  const keys = [5, 4, 3, 2, 1, 0].map((back) => new Date(first(back)).toISOString().slice(0, 7));
  return { keys, since: new Date(first(5) - gulf) };
}

/** This month against last month, in points of agreement. */
export type Change = { kind: 'none' } | { kind: 'few' } | { kind: 'points'; value: number };
/** "below": a line is crossed. "few" and "none": nothing measured, which never counts as crossed or as normal. */
export type LineStatus = 'below' | 'normal' | 'few' | 'none';
export type RankingFigures = { agreement: Rate; overridden: Rate; change: Change; status: LineStatus };
export type RankingView = {
  /** This month over every workspace. */
  agreement: Rate;
  overridden: Rate;
  months: { month: string; agreement: Rate }[];
  byWorkspace: Record<string, RankingFigures>;
};

/** A rate as a cell shows it: nothing counted yet, too few to show, or a whole percent. */
export type Rate = { kind: 'none' } | { kind: 'few' } | { kind: 'percent'; value: number };

export const rate = (part: number, total: number): Rate =>
  total === 0
    ? { kind: 'none' }
    : total < MIN_CELL
      ? { kind: 'few' }
      : { kind: 'percent', value: Math.round((part / total) * 100) };

type Verdicts = { helpful: number; notHelpful: number; corrected: number; total: number };

const verdicts = (rows: QualityCounts['feedback']): Verdicts => {
  const sum = (verdict: string) => rows.filter((r) => r.verdict === verdict).reduce((n, r) => n + r.count, 0);
  const [helpful, notHelpful, corrected] = [sum('helpful'), sum('not_helpful'), sum('corrected')];
  return { helpful, notHelpful, corrected, total: helpful + notHelpful + corrected };
};

const outcomeCount = (rows: QualityCounts['outcomes'], outcome: string) =>
  rows.filter((r) => r.outcome === outcome).reduce((n, r) => n + r.count, 0);

/** Interviews confirming the prior evidence: confirmed out of confirmed and contradicted. */
const confirming = (rows: QualityCounts['outcomes']) => {
  const confirmed = outcomeCount(rows, 'confirmed');
  return rate(confirmed, confirmed + outcomeCount(rows, 'contradicted'));
};

export type VersionRow = {
  key: string;
  templateVersion: string | null;
  deployment: string | null;
  /** How many verdicts the row counts; null under `MIN_CELL`, where the row shows "Too few to show" and no breakdown. */
  total: number | null;
  helpful: Rate;
  notHelpful: Rate;
  corrected: Rate;
  /** Each reason code given with "corrected", with its count; empty while the row is too small to show. */
  reasons: { code: QualityReason; count: number }[];
};

/** One workspace: its name (platform metadata, ADR-012) and, from `MIN_CELL` signals, its counts and rates. */
export type WorkspaceRow =
  | { id: string; name: string; few: true }
  | {
      id: string;
      name: string;
      few: false;
      /** Verdicts and counted interview outcomes together. */
      signals: number;
      helpful: Rate;
      corrected: Rate;
      confirming: Rate;
    };

export type QualityView = {
  helpful: Rate;
  corrected: Rate;
  confirming: Rate;
  versions: VersionRow[];
  workspaces: WorkspaceRow[];
};

/** The page from every workspace's counts: tiles and the version table over all of them, then one row each. */
export function qualityView(all: readonly WorkspaceQuality[]): QualityView {
  const feedback = all.flatMap((w) => w.counts.feedback);
  const outcomes = all.flatMap((w) => w.counts.outcomes);
  const total = verdicts(feedback);
  const groups = Map.groupBy(feedback, (r) => `${r.templateVersion ?? ''}|${r.deployment ?? ''}`);
  const versions = [...groups].map(([key, rows]): VersionRow => {
    const v = verdicts(rows);
    const shown = v.total >= MIN_CELL;
    const reasons = Map.groupBy(
      rows.filter((r) => r.verdict === 'corrected' && r.reasonCode),
      (r) => r.reasonCode as QualityReason,
    );
    return {
      key,
      templateVersion: rows[0]?.templateVersion ?? null,
      deployment: rows[0]?.deployment ?? null,
      total: shown ? v.total : null,
      helpful: rate(v.helpful, v.total),
      notHelpful: rate(v.notHelpful, v.total),
      corrected: rate(v.corrected, v.total),
      reasons: shown
        ? QUALITY_REASONS.flatMap((code) => {
            const count = (reasons.get(code) ?? []).reduce((n, r) => n + r.count, 0);
            return count > 0 ? [{ code, count }] : [];
          })
        : [],
    };
  });
  return {
    helpful: rate(total.helpful, total.total),
    corrected: rate(total.corrected, total.total),
    confirming: confirming(outcomes),
    versions: versions.toSorted((a, b) => (b.total ?? 0) - (a.total ?? 0) || a.key.localeCompare(b.key)),
    workspaces: all.map(({ id, name, counts }): WorkspaceRow => {
      const v = verdicts(counts.feedback);
      const signals = v.total + counts.outcomes.reduce((n, r) => n + r.count, 0);
      // SAFETY: a small workspace shows no number at all, not even its count, so one recruiter cannot be inferred.
      if (signals < MIN_CELL) return { id, name, few: true };
      return {
        id,
        name,
        few: false,
        signals,
        helpful: rate(v.helpful, v.total),
        corrected: rate(v.corrected, v.total),
        confirming: confirming(counts.outcomes),
      };
    }),
  };
}

const agreementIn = (rows: readonly MonthAgreement[], month: string): Rate => {
  const of = rows.filter((r) => r.month === month);
  return rate(
    of.reduce((n, r) => n + r.agreed, 0),
    of.reduce((n, r) => n + r.views, 0),
  );
};
const overriddenIn = (rows: readonly MonthOverrides[], month: string): Rate => {
  const of = rows.filter((r) => r.month === month);
  return rate(
    of.reduce((n, r) => n + r.overridden, 0),
    of.reduce((n, r) => n + r.decisions, 0),
  );
};

/** Whether a line is crossed. The shown whole percent is what is compared, so "70%" is never "below 70%". */
// SAFETY: a figure that is not shown (too few, or none) never flags a workspace.
export function lineStatus(agreement: Rate, overridden: Rate, lines: AlertLines): LineStatus {
  if (agreement.kind === 'percent' && agreement.value < lines.agreementMin) return 'below';
  if (overridden.kind === 'percent' && overridden.value > lines.overridesMax) return 'below';
  const kinds = [agreement.kind, overridden.kind];
  return kinds.includes('percent') ? 'normal' : kinds.includes('few') ? 'few' : 'none';
}

const changeOf = (now: Rate, before: Rate): Change =>
  now.kind === 'percent' && before.kind === 'percent'
    ? { kind: 'points', value: now.value - before.value }
    : now.kind === 'few' || before.kind === 'few'
      ? { kind: 'few' }
      : { kind: 'none' };

/** The ranking figures: this month's tiles, the six months of agreement, and each workspace's row (AIV-P5-024). */
export function rankingView(all: readonly WorkspaceRanking[], months: string[], lines: AlertLines): RankingView {
  const agreement = all.flatMap((w) => w.agreement);
  const month = months.at(-1) ?? '';
  const previous = months.at(-2) ?? '';
  return {
    agreement: agreementIn(agreement, month),
    overridden: overriddenIn(
      all.flatMap((w) => w.overrides),
      month,
    ),
    months: months.map((m) => ({ month: m, agreement: agreementIn(agreement, m) })),
    byWorkspace: Object.fromEntries(
      all.map((w) => {
        const now = agreementIn(w.agreement, month);
        const overridden = overriddenIn(w.overrides, month);
        return [
          w.id,
          {
            agreement: now,
            overridden,
            change: changeOf(now, agreementIn(w.agreement, previous)),
            status: lineStatus(now, overridden, lines),
          },
        ];
      }),
    ),
  };
}
