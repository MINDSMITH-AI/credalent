import type { ComponentProps } from 'react';
import { cx } from './cx.ts';
import { fieldClass } from './Field.tsx';

/**
 * A native select whose list opens below it in browsers with customisable selects (Chrome 135+; the others keep the
 * platform popup). Only for a page on a script budget (the public footer's theme switch): everywhere else use Select.
 * It has its own entry (`@credalent/ui/native-select`) so the Radix Select code never reaches that page.
 */
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <span className="relative block">
      <select
        className={cx(fieldClass, 'select-below h-11 cursor-pointer appearance-none pe-9', className)}
        {...props}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="m4 6 4 4 4-4" />
      </svg>
    </span>
  );
}
