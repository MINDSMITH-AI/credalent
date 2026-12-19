'use client';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import type { ReactElement, ReactNode } from 'react';

export type PopoverProps = {
  /** One focusable element, e.g. an IconButton; it opens the popover on Enter, Space or a press. */
  trigger: ReactElement;
  /** The popover's accessible name. */
  label: string;
  /** A short list of actions (a row's ⋯ menu): narrow, tight padding. */
  menu?: boolean;
  children: ReactNode;
};

/**
 * A small panel of controls beside its trigger. Radix gives the keyboard path: Escape closes it and returns focus to the
 * trigger, Tab moves through its controls and out of it closes it. Not for a decision that needs a confirm: use Dialog.
 */
// shortcut: opens below, end-aligned, with physical sides that do not flip in RTL; add side/align props when a second use needs them
export function Popover({ trigger, label, menu = false, children }: PopoverProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      {/* Beside its trigger, not in a portal at the body's end, as Tooltip: inside the page's landmarks. */}
      <PopoverPrimitive.Content
        side="bottom"
        align="end"
        sideOffset={6}
        aria-label={label}
        className={`z-50 flex max-w-full flex-col rounded-card border border-border bg-surface-raised text-body text-text shadow-pop ${menu ? 'w-56 gap-1 p-1' : 'w-80 gap-4 p-4'}`}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Root>
  );
}
