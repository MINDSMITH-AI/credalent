import { cx } from './cx.ts';

export type StepsProps = {
  /** Three to five one-word step names, in order. */
  steps: readonly string[];
  /** Zero-based index of the current step; earlier steps are done. */
  current: number;
  /** Names the list, e.g. "Create a job". */
  label: string;
  /** Spoken after a finished step's name, e.g. "done". */
  doneLabel: string;
  className?: string;
};

/** Credalent Blue `.cr-steps`: numbered progress in a short fixed flow. Only the numbers show on a phone. */
export function Steps({ steps, current, label, doneLabel, className }: StepsProps) {
  return (
    <ol aria-label={label} className={cx('flex gap-2', className)}>
      {steps.map((name, i) => {
        const done = i < current;
        const on = i === current;
        return (
          <li
            key={name}
            aria-current={on ? 'step' : undefined}
            className={cx(
              'flex flex-1 items-center gap-2 border-b-3 pb-2 text-meta font-bold',
              done || on ? 'border-score-fill' : 'border-score-track text-text-3',
              done && 'text-text',
              on && 'text-brand-text',
            )}
          >
            <span
              aria-hidden="true"
              className={cx(
                'grid size-5.5 shrink-0 place-items-center rounded-full text-chip',
                done && 'bg-score-fill text-on-brand',
                on && 'bg-brand-subtle text-brand-text inset-ring-2 inset-ring-score-fill',
                !done && !on && 'bg-score-track text-text-2',
              )}
            >
              {i + 1}
            </span>
            <span className="max-sm:sr-only">{name}</span>
            {done && <span className="sr-only">{doneLabel}</span>}
          </li>
        );
      })}
    </ol>
  );
}
