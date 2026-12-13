import { cx } from './cx.ts';

export type RankProps = {
  /** The place in the list, 1-based. */
  n: number;
  /** The top pick: brand fill, on-brand text. */
  top?: boolean;
  className?: string;
};

/** Credalent Blue `.cr-rank`: a 32 px numbered circle leading a row, ink on a subtle surface. */
export function Rank({ n, top = false, className }: RankProps) {
  return (
    <span
      className={cx(
        'grid size-8 flex-none place-items-center rounded-full text-label font-bold tabular-nums',
        top ? 'bg-brand text-on-brand' : 'bg-surface-subtle text-text',
        className,
      )}
    >
      {n}
    </span>
  );
}
