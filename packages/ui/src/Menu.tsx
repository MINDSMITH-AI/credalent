'use client';

import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';
import { cloneElement, useRef, useState, type ReactElement, type ReactNode } from 'react';

export type MenuItem = {
  id: string;
  /** The words shown beside the icon. */
  label: string;
  /** The accessible name when the item must name its subject too: "Remove from job: Sara Al Qahtani". */
  name?: string | undefined;
  /** One decorative icon, `aria-hidden` (a lucide icon at `size-4`): every item has one, so items read at a glance. */
  icon: ReactNode;
  disabled?: boolean | undefined;
  /** Archive, Remove, Revoke: in the error colour, as Button's `destructive` (AIV-P1-694). */
  destructive?: boolean | undefined;
} & (
  | {
      /** Runs on a press, Enter or Space; the menu then closes and focus returns to the trigger. */
      onSelect: () => void;
      link?: never;
    }
  | {
      /** A link: pass the app's own link element, e.g. `<Link href={…} />`; it gets the icon and label. */
      link: ReactElement;
      onSelect?: never;
    }
);

export type MenuProps = {
  /** One focusable element, e.g. an IconButton; it opens the menu on Enter, Space or a press, and names the menu. */
  trigger: ReactElement;
  items: readonly MenuItem[];
};

const itemClass =
  'flex min-h-11 w-full cursor-pointer select-none items-center gap-2 rounded-control px-2.5 text-start text-body ' +
  'transition-colors duration-motion ease-case motion-reduce:transition-none data-highlighted:bg-surface-subtle ' +
  'data-disabled:cursor-not-allowed data-disabled:opacity-50';
// One colour class each: two on one element would be decided by stylesheet order, not by this list.
const itemColour = { plain: 'text-text-2 data-highlighted:text-text', destructive: 'text-err-text' };

/**
 * A menu of actions that opens over the page beside its trigger, never inside the layout, so opening it moves nothing
 * and a table's scroll box never clips it (fixed position). Radix gives the keyboard path: Enter, Space or ArrowDown
 * opens it on the first item, the arrows move, Escape or a choice closes it and returns focus to the trigger, and a
 * press outside or Tab closes it. Not for a decision that needs a confirm: an item opens the preview or Dialog.
 */
// shortcut: opens below, end-aligned, with physical sides that do not flip in RTL; add side/align props when a use needs them
export function Menu({ trigger, items }: MenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    // Not modal: the page keeps scrolling and its tooltips work while it is open, as a menu in a table should.
    <MenuPrimitive.Root modal={false} open={open} onOpenChange={setOpen}>
      <MenuPrimitive.Trigger asChild ref={triggerRef}>
        {trigger}
      </MenuPrimitive.Trigger>
      {/* Beside its trigger, not in a portal at the body's end, as Tooltip and Popover: inside the page's landmarks. */}
      <MenuPrimitive.Content
        side="bottom"
        align="end"
        sideOffset={4}
        collisionPadding={8}
        // Radix returns focus to the trigger a tick after closing; focus an action moved on (a preview it opened) stays there.
        onCloseAutoFocus={(event) => {
          if (document.activeElement && document.activeElement !== document.body) event.preventDefault();
        }}
        // Radix blocks Tab inside a menu; Tab closes it instead, focus back on the trigger.
        onKeyDown={(event) => {
          if (event.key === 'Tab') setOpen(false);
          // Radix closes it in the capture phase; stopped here, Escape closes only this menu, not a menu around it.
          if (event.key === 'Escape') event.stopPropagation();
        }}
        // Never taller than the room Radix measures beside the trigger: a long menu scrolls inside (AIV-P1-694).
        style={{ maxHeight: 'var(--radix-dropdown-menu-content-available-height)' }}
        className="z-50 flex min-w-48 flex-col gap-0.5 overflow-y-auto rounded-card border border-border bg-surface-raised p-1 shadow-pop"
      >
        {items.map(({ id, label: words, name, icon, disabled, destructive, onSelect, link }) => {
          const body = (
            <>
              <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
                {icon}
              </span>
              {words}
            </>
          );
          return (
            <MenuPrimitive.Item
              key={id}
              disabled={disabled}
              aria-label={name}
              // The trigger takes focus before the action runs, so a preview it opens returns focus there (AIV-P1-168).
              onSelect={
                onSelect &&
                (() => {
                  triggerRef.current?.focus();
                  onSelect();
                })
              }
              asChild={Boolean(link)}
              className={`${itemClass} ${itemColour[destructive ? 'destructive' : 'plain']}`}
            >
              {link ? cloneElement(link, undefined, body) : body}
            </MenuPrimitive.Item>
          );
        })}
      </MenuPrimitive.Content>
    </MenuPrimitive.Root>
  );
}
