'use client';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import type { ReactElement, ReactNode } from 'react';

export type PopoverProps = {
  /** One focusable element, e.g. an IconButton; it opens the popover on Enter, Space or a press. */
  trigger: ReactElement;
  /** The popover's accessible name. */
  label: string;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
};

/**
 * A small panel of controls beside its trigger. Radix gives the keyboard path: Escape closes it and returns focus to the
 * trigger, Tab moves through its controls and out of it closes it. Not for a decision that needs a confirm: use Dialog.
 */
// shortcut: Radix sides are physical (left/right), so they do not flip in RTL; map start/end when Arabic ships
export function Popover({ trigger, label, children, side = 'bottom', align = 'end' }: PopoverProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      {/* Beside its trigger, not in a portal at the body's end, as Tooltip: inside the page's landmarks. */}
      <PopoverPrimitive.Content
        side={side}
        align={align}
        sideOffset={6}
        aria-label={label}
        className="z-50 flex w-80 max-w-full flex-col gap-4 rounded-card border border-border bg-surface-raised p-4 text-body text-text shadow-pop"
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Root>
  );
}
