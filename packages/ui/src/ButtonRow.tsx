import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type ButtonSlots = {
  /** At the far left: a destructive action, or a line about what the main button will do. */
  start?: ReactNode;
  /** Cancel, Back or Close: first of the buttons on the right. */
  cancel?: ReactNode;
  /** Any other action, between Cancel and the main button. */
  secondary?: ReactNode;
  /** The one the person came to press: last. */
  main?: ReactNode;
};

/**
 * The one row of buttons (AIV-P2-243): right-aligned, Cancel first, the main button last, whatever order the caller
 * names them in. DOM order is the drawn order, so Tab follows it. DialogFooter, FormFooter and the preview use it.
 */
export function ButtonRow({ start, cancel, secondary, main, className }: ButtonSlots & { className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center justify-end gap-2', className)}>
      {start && <div className="me-auto flex flex-wrap items-center gap-2">{start}</div>}
      {cancel}
      {secondary}
      {main}
    </div>
  );
}
