import type { CandidateRow } from './ranking.ts';
import { scored } from './simple.ts';

// The "Who is ahead, and how sure are we?" chart (AIV-P1-035). Pure: stage mapping and the artboard's scale.

// The stage names sit above the plot (labelY), and 32 is left under 0 so a dot at 0 is whole and clear (AIV-P1-530).
export const CHART = { width: 1000, height: 330, left: 70, right: 980, top: 56, bottom: 298, labelY: 22 } as const;
export const STAGES = 4;
/** The most dots drawn: the top seven scored rows, so the labels stay readable. */
const CHART_MAX = 7;
const MIN_SPACING = 31;
const columnWidth = (CHART.right - CHART.left) / STAGES;

/** Score 0-100 to a y coordinate, 298 to 56. */
export const scoreY = (score: number) => CHART.bottom - (score / 100) * (CHART.bottom - CHART.top);
export const columnEdge = (column: number) => CHART.left + columnWidth * column;
export const columnCentre = (column: number) => columnEdge(column) + columnWidth / 2;

/**
 * The column a row sits in: the last completed round, so "Round 1 complete" is column 1 and no interview is column 0.
 * An open round N is still on the way, so it sits at N-1 (Round 1 scheduled stays in "Evidence assessed").
 */
// shortcut: a round past 3 stays in the fourth column, "Round 3 complete" (the artboard draws four); extend if jobs plan longer processes.
export function stageColumn(interview: CandidateRow['interview']): number {
  if (!interview) return 0;
  return Math.min(interview.status === 'completed' ? interview.round : interview.round - 1, STAGES - 1);
}

type ChartPoint = {
  id: string;
  name: string;
  initials: string;
  backed: number;
  bound: number;
  /** The exact "up to" figure the dot's name states, whatever zone the line is drawn to (AIV-P1-488). */
  upTo: number;
  /** A claims-only row's band: its range is stated, never an exact "up to" its band's order contradicts (AIV-P1-277). */
  band: { from: number; to: number } | null;
  column: number;
  x: number;
};

/** Up to seven scored rows in rank order, centred in their column, never closer than 31 so the dots do not overlap. */
export function chartPoints(
  rows: CandidateRow[],
  display: (row: CandidateRow) => { name: string; initials: string },
): ChartPoint[] {
  const top = scored(rows).slice(0, CHART_MAX);
  const columns = top.map((row) => stageColumn(row.interview));
  return top.map((row, i) => {
    const { score } = row;
    const column = columns[i] ?? 0;
    const inColumn = columns.filter((c) => c === column).length;
    const index = columns.slice(0, i).filter((c) => c === column).length;
    const spacing = Math.max(MIN_SPACING, columnWidth / (inColumn + 1));
    return {
      id: row.id,
      ...display(row),
      backed: score.backedScore,
      bound: score.band?.to ?? score.upperBound,
      upTo: score.upperBound,
      band: score.band ? { from: score.band.from, to: score.band.to } : null,
      column,
      x: Math.round(columnCentre(column) + (index - (inColumn - 1) / 2) * spacing),
    };
  });
}

/** First and last initials, as the artboard draws them ("Sara Al Qahtani" is "SQ"); one word gives one letter. */
export function chartInitials(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  const [first, last] = [words[0], words.at(-1)];
  return ((first?.[0] ?? '') + (words.length > 1 ? (last?.[0] ?? '') : '')).toUpperCase();
}

/**
 * Whether the chart compares anything: someone scored has completed an interview round. Until then every dot sits in
 * "Evidence assessed" and the table already says it, so the page shows a short line instead of a mostly empty chart.
 */
export const hasStageData = (rows: CandidateRow[]) => scored(rows).some((row) => stageColumn(row.interview) > 0);
