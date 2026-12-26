import type { ComponentProps, ReactNode } from 'react';
import { cx } from './cx.ts';

export type CheckboxProps = Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode };

/**
 * A native checkbox inside its label, so the whole row is the target; checked state is drawn in ink.
 * `ref` and other input props go to the input; `className` styles the label row and is for layout only.
 */
export function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label
      className={cx(
        'inline-flex min-h-11 cursor-pointer items-center gap-3 text-body text-text',
        'has-disabled:cursor-not-allowed has-disabled:text-text-3',
        className,
      )}
    >
      <input
        type="checkbox"
        className="size-4.5 shrink-0 cursor-pointer accent-action disabled:cursor-not-allowed"
        {...props}
      />
      {label}
    </label>
  );
}
