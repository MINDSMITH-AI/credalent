'use client';

import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { cx } from './cx.ts';

const GroupContext = createContext<{ openId: string | null; setOpenId: (id: string | null) => void } | null>(null);

/** Accordions inside it keep one row open at a time; opening one closes the others. Outside a group each keeps its own state. In a group `defaultOpen` is ignored: rows start closed. */
export function AccordionGroup({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return <GroupContext value={{ openId, setOpenId }}>{children}</GroupContext>;
}

export type AccordionProps = {
  /** The heading button's words. */
  title: ReactNode;
  children: ReactNode;
  /** Controlled state; leave out to let the accordion keep its own. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  /**
   * Credalent Blue `.cr-x` row (AIV-P1-504): set `toggleLabel` (the 44 px chevron button's name, e.g. "Show detail") to
   * get a summary row with `leading` (a Tile), `meta`, one `action` (a Button or Link) and the body on surface-subtle.
   * Without it the whole title is the button, as before.
   */
  toggleLabel?: string;
  leading?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  /** With `toggleLabel`: a click anywhere on the row opens it, not only the chevron (which stays the keyboard's way). */
  rowToggles?: boolean;
};

/**
 * One collapsible section (AIV-P1-381): a real button with a chevron that turns when open, `aria-expanded` and
 * `aria-controls`; Enter and Space toggle it as for any button. Replaces the browser's disclosure triangle.
 * The closed panel is `hidden`, so its controls leave the tab order and the accessibility tree.
 */
export function Accordion({
  title,
  children,
  open,
  defaultOpen = false,
  onOpenChange,
  className,
  toggleLabel,
  leading,
  meta,
  action,
  rowToggles,
}: AccordionProps) {
  const [own, setOwn] = useState(defaultOpen);
  const panel = useId();
  const group = useContext(GroupContext);
  // In a group the group's open row wins over defaultOpen; a controlled `open` wins over both.
  const shown = open ?? (group ? group.openId === panel : own);
  const toggle = () => {
    if (group) group.setOpenId(shown ? null : panel);
    else setOwn(!shown);
    onOpenChange?.(!shown);
  };
  const chevron = (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cx(
        'size-4.5 shrink-0 transition-transform duration-motion ease-case motion-reduce:transition-none',
        shown && 'rotate-180',
      )}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
  if (toggleLabel) {
    return (
      <div className={cx('border-t border-border', className)}>
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the chevron button is the keyboard and screen-reader control; this only widens its pointer target */}
        <div
          className={cx(
            'flex items-center gap-4 py-3 ps-6 pe-4 text-label max-sm:flex-wrap',
            rowToggles && 'cursor-pointer',
          )}
          onClick={
            rowToggles
              ? (event) => {
                  // Dragging to select the row's words ends in a click too.
                  if (window.getSelection()?.toString()) return;
                  if (!(event.target as Element).closest('a, button, input, label')) toggle();
                }
              : undefined
          }
        >
          {leading}
          <div className="min-w-0 flex-1 max-sm:basis-40">
            <div className="font-bold text-text">{title}</div>
            {meta && <div className="text-meta text-text-2">{meta}</div>}
          </div>
          {/* On a phone the action takes its own line, under the title, so neither is squeezed (AIV-P1-530). */}
          {action && <div className="contents max-sm:order-last max-sm:block max-sm:w-full max-sm:ps-13">{action}</div>}
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={panel}
            aria-label={toggleLabel}
            onClick={toggle}
            className="grid size-11 flex-none place-items-center rounded-control text-text-3 hover:bg-surface-subtle hover:text-text"
          >
            {chevron}
          </button>
        </div>
        <div
          id={panel}
          hidden={!shown}
          className={cx(
            'flex-col gap-3 border-t border-border bg-surface-subtle px-6 pt-4 pb-5 text-label',
            shown && 'flex',
          )}
        >
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className={cx('border-t border-border first:border-t-0', className)}>
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={panel}
        onClick={toggle}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-control py-2.5 text-start font-bold text-text"
      >
        {title}
        {chevron}
      </button>
      <div id={panel} hidden={!shown}>
        {children}
      </div>
    </div>
  );
}
