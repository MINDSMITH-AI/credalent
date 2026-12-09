'use client';

import { useId, useState, type ReactNode } from 'react';
import { cx } from './cx.ts';

export type AccordionProps = {
  /** The heading button's words. */
  title: ReactNode;
  children: ReactNode;
  /** Controlled state; leave out to let the accordion keep its own. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

/**
 * One collapsible section (AIV-P1-381): a real button with a chevron that turns when open, `aria-expanded` and
 * `aria-controls`; Enter and Space toggle it as for any button. Replaces the browser's disclosure triangle.
 * The closed panel is `hidden`, so its controls leave the tab order and the accessibility tree.
 */
export function Accordion({ title, children, open, defaultOpen = false, onOpenChange, className }: AccordionProps) {
  const [own, setOwn] = useState(defaultOpen);
  const shown = open ?? own;
  const panel = useId();
  const toggle = () => {
    setOwn(!shown);
    onOpenChange?.(!shown);
  };
  return (
    <div className={cx('border-t border-border first:border-t-0', className)}>
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={panel}
        onClick={toggle}
        className="flex min-h-10 w-full items-center justify-between gap-3 rounded-control py-2.5 text-start font-semibold text-text pointer-coarse:min-h-11"
      >
        {title}
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className={cx(
            'size-4 shrink-0 transition-transform duration-120 ease-case motion-reduce:transition-none',
            shown && 'rotate-180',
          )}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <div id={panel} hidden={!shown}>
        {children}
      </div>
    </div>
  );
}
