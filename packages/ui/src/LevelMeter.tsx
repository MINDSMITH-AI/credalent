import { cx } from './cx.ts';

export type LevelMeterProps = {
  /** The level a job needs, 1 to 5; or a count of `of`, e.g. competencies that meet the job's need. */
  level: number;
  /** The number of segments: 5 levels by default; the rubric's competency count on the ranking (AIV-P1-034). */
  of?: number;
  /** "4 of 5", from i18n. */
  label: string;
};

/** The level a job needs (CHome and CJob artboards .seg): neutral ink segments, so a need never reads as a grade. The empty
 * segment is drawn as Credalent Blue's empty .cr-str pip. */
export function LevelMeter({ level, of = 5, label }: LevelMeterProps) {
  return (
    // A count of competencies takes the width of 5 levels whatever the count, its words under it, so a ranking on 11 of
    // them fits a 1280 px window (AIV-P1-801).
    <span className={cx('inline-flex whitespace-nowrap', of > 5 ? 'flex-col gap-1' : 'items-center gap-2')}>
      {/* Decorative: the words carry the meaning. */}
      <span aria-hidden="true" className={cx('inline-flex', of > 5 ? 'w-20.5 gap-0.5' : 'gap-0.75')}>
        {Array.from({ length: of }, (_, n) => n + 1).map((i) => (
          <span
            key={i}
            className={cx(
              'h-2 rounded-xs',
              of > 5 ? 'min-w-0 flex-1' : 'w-3.5',
              i <= level ? 'bg-text' : 'border border-field-border',
            )}
          />
        ))}
      </span>
      <span className="text-text tabular-nums">{label}</span>
    </span>
  );
}
