'use client';

import type { ReactNode } from 'react';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';

/**
 * AGENTS.md 1.5: a bulk action only builds a preview; the change happens when a person confirms it there (AIV-P0-024).
 * The type rejects a handler that returns nothing or a promise, which is what a direct mutation would return.
 */
export type BulkPreviewHandler<P extends object> = (ids: readonly string[]) => P & { then?: never };

export type BulkAction<P extends object> = {
  id: string;
  /** While `disabled`, the label is the reason, e.g. "Compare up to 3 at a time" (Button: never opacity alone). */
  label: string;
  /** In a crowded bar: the words to show, taken from `label`, which stays the accessible name (WCAG 2.5.3). */
  shortLabel?: string;
  /** One decorative icon before the words, `aria-hidden` (a lucide icon at `size-4`). */
  icon?: ReactNode;
  disabled?: boolean;
  preview: BulkPreviewHandler<P>;
};

export type BulkActionBarProps<P extends object> = {
  /** Names the bar while it shows, from i18n, e.g. "Bulk actions". */
  label: string;
  /** Every selected id, including rows the current filter hides: the actions act on all of them. */
  selectedIds: readonly string[];
  /** From i18n with the plural, e.g. "2 selected". */
  selectedLabel: string;
  /**
   * Caller contract: when the filter hides selected rows, either clear the selection on filter change or pass this,
   * e.g. "1 hidden by the filter", so a preview never covers a row the person cannot see without saying so.
   */
  hiddenLabel?: string | undefined;
  actions: BulkAction<P>[];
  /** Receives the preview an action built; the caller opens the preview-confirm card with it. */
  onPreview: (preview: P) => void;
  /** For layout, not for size or colour. */
  className?: string;
  /** More selection controls after the actions, such as "Select all N matching" and "Clear selection". */
  children?: ReactNode;
};

/**
 * Shows while rows are selected. Render it after the table: it sticks to the foot of the window while the table
 * scrolls past (owner, 18 Dec 2026), so ticking a row never moves the table and the actions stay in reach. In the
 * page's flow, it takes its own height, so nothing ends under it. Docked, not floating (AIV-P1-E23): as wide as the
 * table and flush with the foot of the window, so a row is either above it or out of sight; a floating bar left rows
 * showing beside and under it whose checkboxes it covered. Under the assistant's floating window and corner icon and
 * dialogs (z-30); styles.css keeps its controls clear of both. The count is a live status, kept mounted so each change
 * is announced.
 */
export function BulkActionBar<P extends object>({
  label,
  selectedIds,
  selectedLabel,
  hiddenLabel,
  actions,
  onPreview,
  className,
  children,
}: BulkActionBarProps<P>) {
  const open = selectedIds.length > 0;
  return (
    // Named only while open: an unnamed section has no role, so the closed bar is not announced as an empty region.
    <section
      aria-label={open ? label : undefined}
      data-bulk-bar={open || undefined}
      className={cx(
        open &&
          'sticky bottom-0 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-card border border-b-0 border-border-strong bg-surface-raised p-3 shadow-pop print:hidden',
        open && className,
      )}
    >
      <output className={open ? 'text-body font-bold text-text tabular-nums' : 'sr-only'}>
        {open ? [selectedLabel, hiddenLabel].filter(Boolean).join(' · ') : ''}
      </output>
      {open && (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action.id}
              disabled={action.disabled}
              aria-label={action.shortLabel && action.label}
              onClick={() => onPreview(action.preview(selectedIds))}
            >
              {action.icon}
              {action.shortLabel ?? action.label}
            </Button>
          ))}
          {children}
        </div>
      )}
    </section>
  );
}
