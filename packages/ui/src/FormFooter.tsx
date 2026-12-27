import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type FormFooterProps = {
  /** The failed save's message: on the left with an icon, in place of the note and "Unsaved changes", announced at once. */
  error?: ReactNode;
  /** A destructive action (Archive): a secondary button in the error colour with an icon and a word, at the far left. */
  destructive?: ReactNode;
  /** One line about what Save does here ("A second person approves before this goes live."): on the left. */
  note?: ReactNode;
  /** "Unsaved changes", on the left: set only while the form differs from the saved record. */
  unsaved?: ReactNode;
  className?: string;
  /** The buttons in reading order: Cancel (ghost), any secondary action, then the one primary last. */
  children: ReactNode;
};

/**
 * The one bottom bar of a page (DESIGN.md "Bottom bar", AIV-P1-760): 64 px on --surface with a top border, the one line
 * that matters on the left and the buttons on the right. In the signed-in shell it is fixed to the foot of the window,
 * from the sidebar's edge to the window's edge, outside what scrolls (styles.css `data-page-bar`); anywhere else it
 * sticks to the foot of the window as wide as its form. The caller passes the text; this package has no messages.
 */
export function FormFooter({ error, destructive, note, unsaved, className, children }: FormFooterProps) {
  return (
    <div
      data-page-bar
      className={cx(
        'sticky bottom-0 z-10 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-surface pt-2.25 pb-2.5',
        className,
      )}
    >
      {destructive}
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-body font-bold text-err-text">
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 4.75v4M8 11v.25" />
          </svg>
          {error}
        </p>
      )}
      {!error && note && <p className="text-meta text-text-2">{note}</p>}
      {/* Always rendered, so a screen reader hears the note appear. A failed save's message stands in its place. */}
      <output className="flex items-center gap-1.5 text-meta text-text-2">
        {!error && unsaved && (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-text-2" />
            {unsaved}
          </>
        )}
      </output>
      <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}
