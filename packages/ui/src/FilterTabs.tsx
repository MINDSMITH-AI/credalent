'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Choices, type Look } from './RadioGroup.tsx';

/** `count` is optional; it is a word where a number would mislead, e.g. "Not yet available" for a source not built (AGENTS.md 1.7). */
export type FilterTab = { value: string; label: ReactNode; count?: number | string };

export type FilterTabsProps = {
  /** Names the group for assistive technology, from i18n, e.g. "Filter applications". */
  label: string;
  tabs: FilterTab[];
  /** The caller keeps this in the URL; the tabs only report a change. */
  value: string;
  /** Fires on every arrow press, so update the URL with router.replace, not push, or each press adds history. */
  onValueChange: (value: string) => void;
  /** Inside a `Toolbar`, which draws the line the current tab sits on. */
  bare?: boolean;
};

// The same native radio group as SegmentedControl, drawn as an underlined tab row. Under 768 px the row never wraps: it
// scrolls sideways with a fade at its end (AIV-P1-358); the padding keeps the focus ring and the last tab clear of the
// clip and the fade. The row is positioned so the hidden radios (absolute) stay inside its clip and do not widen the page.
const tabsLook: Look = {
  legend: 'sr-only',
  list: 'relative flex gap-1 max-md:overflow-x-auto max-md:p-1 max-md:pe-8 max-md:scroll-fade-end md:flex-wrap',
  option:
    '-mb-px inline-flex min-h-11 cursor-pointer items-center gap-1.5 border-b-2 border-transparent px-3 text-label ' +
    'font-bold text-text-2 transition-colors duration-motion ease-case motion-reduce:transition-none ' +
    'hover:text-text has-checked:border-brand has-checked:text-brand-text ' +
    'has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
  input: 'sr-only',
  current: true,
};

/**
 * Filter tabs with counts ("All 5 · Needs your action 2"). They filter one list and have no tab panels, so they are a
 * native radio group: one Tab stop, and the arrow keys move and select in the reading direction, with no custom code.
 */
export function FilterTabs({ label, tabs, value, onValueChange, bare }: FilterTabsProps) {
  const root = useRef<HTMLDivElement>(null);
  // Centre the current tab in the scrolling row. Scrolls the row only, never the page, and jumps (no smooth scroll).
  useEffect(() => {
    const tab = root.current?.querySelector(`input[value="${CSS.escape(value)}"]`)?.closest('label');
    const row = tab?.parentElement;
    if (!tab || !row) return;
    const a = tab.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    row.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
  }, [value]);
  return (
    <div ref={root}>
      <Choices
        look={bare ? tabsLook : { ...tabsLook, list: `${tabsLook.list} border-b border-border` }}
        legend={label}
        value={value}
        onValueChange={onValueChange}
        options={tabs.map((tab) => ({
          value: tab.value,
          label: (
            <>
              {tab.label}
              {tab.count !== undefined && (
                <>
                  {' '}
                  <span className="rounded-full bg-surface-subtle px-1.5 text-meta tabular-nums text-text-2">
                    {tab.count}
                  </span>
                </>
              )}
            </>
          ),
        }))}
      />
    </div>
  );
}
