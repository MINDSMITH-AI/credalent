import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type FormFooterProps = {
  /** The failed save's message: the first line of the bar, with an icon, announced at once. */
  error?: ReactNode;
  /** A destructive action (Archive): a secondary button in the error colour with an icon and a word, at the far left. */
  destructive?: ReactNode;
  /** "Unsaved changes": set only while the form differs from the saved record. */
  unsaved?: ReactNode;
  className?: string;
  /** The buttons in reading order: Cancel (ghost), any secondary action, then the one primary last. */
  children: ReactNode;
};

/**
 * Credalent Design System form footer (DESIGN.md Forms): sticks to the bottom of the window as wide as its form, on
 * --surface with a top border. The caller passes the text; this package has no messages.
 */
export function FormFooter({ error, destructive, unsaved, className, children }: FormFooterProps) {
  return (
    <div className={cx('sticky bottom-0 z-10 flex flex-col gap-2 border-t border-border bg-surface py-3', className)}>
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
      <div className="flex flex-wrap items-center gap-2">
        {destructive}
        <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
          {/* Always rendered, so a screen reader hears the note appear. */}
          <output className="flex items-center gap-1.5 text-meta text-text-2">
            {unsaved && (
              <>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-text-2" />
                {unsaved}
              </>
            )}
          </output>
          {children}
        </div>
      </div>
    </div>
  );
}
