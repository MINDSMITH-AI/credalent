// No 'use client': Toolbar and ToolbarSearch render on the server, so a public page ships no script for them
// (AIV-P1-694, the /jobs script budget); ToolbarSelect, which needs useId and onChange, is in ToolbarSelect.tsx.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from './cx.ts';
import { Input } from './Field.tsx';

export type ToolbarProps = {
  /** Names the group for assistive technology, from i18n, e.g. "Filter candidates". */
  label: string;
  /** Which records: status tabs with counts (`FilterTabs bare`). */
  start?: ReactNode;
  /** In this order: search, selects, view switch. */
  end?: ReactNode;
};

/** One row, on one line rule, for everything that narrows or switches a page's content (AIV-P1-530). */
export function Toolbar({ label, start, end }: ToolbarProps) {
  return (
    <fieldset
      aria-label={label}
      className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border"
    >
      <div className="min-w-0 max-md:w-full">{start}</div>
      {end && <div className="flex flex-wrap items-center gap-3 pb-2 max-md:w-full">{end}</div>}
    </fieldset>
  );
}

/** The one search box of every list (AIV-P1-694): a magnifier, 256 px, full on a phone; its label is its name. */
export function ToolbarSearch({ label, className, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <span className="relative block w-64 max-md:w-full">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3 3" />
      </svg>
      <Input type="search" aria-label={label} placeholder={label} className={cx('ps-10', className)} {...props} />
    </span>
  );
}
