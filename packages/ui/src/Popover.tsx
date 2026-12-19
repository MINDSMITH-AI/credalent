'use client';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import type { ReactElement, ReactNode } from 'react';

export type PopoverProps = {
  /** One focusable element, e.g. an IconButton; it opens the popover on Enter, Space or a press. */
  trigger: ReactElement;
  /** The popover's accessible name. */
  label: string;
  children: ReactNode;
};

/**
 * A small panel of controls beside its trigger. Radix gives the keyboard path: Escape closes it and returns focus to the
 * trigger, Tab moves through its controls and out of it closes it. Not for a decision that needs a confirm: use Dialog.
 */
// shortcut: opens below, end-aligned, with physical sides that do not flip in RTL; add side/align props when a second use needs them
export function Popover({ trigger, label, children }: PopoverProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      {/* Beside its trigger, not in a portal at the body's end, as Tooltip: inside the page's landmarks. */}
      <PopoverPrimitive.Content
        side="bottom"
        align="end"
        sideOffset={6}
        collisionPadding={8}
        aria-label={label}
        // Never taller than the room beside the trigger: the Apply link panel scrolls inside at 390 px (AIV-P1-694).
        style={{ maxHeight: 'var(--radix-popover-content-available-height)' }}
        className="z-50 flex w-80 max-w-full flex-col gap-4 overflow-y-auto rounded-card border border-border bg-surface-raised p-4 text-body text-text shadow-pop"
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Root>
  );
}
