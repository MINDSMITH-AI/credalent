import { cx } from './cx.ts';

export type RankProps = {
  /** The place in the list, 1-based. */
  n: number;
  className?: string;
};

/** Credalent Blue `.cr-rank`: a 32 px numbered circle leading a row, ink on a subtle surface. */
export function Rank({ n, className }: RankProps) {
  return (
    <span
      className={cx(
        'grid size-8 flex-none place-items-center rounded-full bg-surface-subtle text-label font-bold tabular-nums text-text',
        className,
      )}
    >
      {n}
    </span>
  );
}
