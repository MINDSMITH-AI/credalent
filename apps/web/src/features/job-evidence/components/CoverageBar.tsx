'use client';
// A candidate's CV coverage as one bar: solid = backed by work, hatched = CV only (a claim, counted zero in backed),
// empty = not mentioned. Decorative: the percentages beside it say the same in words. Never takes the agency colour.

import { triSplit, type ScoredRow } from '../domain/jobEvidence.ts';

export function CoverageBar({
  row,
  className = 'h-1.5',
}: {
  row: Pick<ScoredRow, 'backed' | 'toVerify' | 'covers'>;
  className?: string;
}) {
  const { backed, cvOnly } = triSplit(row);
  return (
    <span
      aria-hidden="true"
      className={`flex w-full overflow-hidden rounded-full bg-surface-subtle inset-ring inset-ring-border ${className}`}
    >
      <span className="score-solid h-full" style={{ width: `${backed}%` }} />
      <span className="score-hatch h-full" style={{ width: `${cvOnly}%` }} />
    </span>
  );
}
