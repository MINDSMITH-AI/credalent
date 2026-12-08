'use client';

import type { ReactNode } from 'react';
import { Button, type ButtonProps } from './Button.tsx';
import { Tooltip } from './Tooltip.tsx';

export type IconButtonProps = Omit<ButtonProps, 'size' | 'children'> & {
  /** The action in a few words: the tooltip, and the accessible name unless `aria-label` says more (WCAG 2.5.3). */
  label: string;
  /** One decorative icon, `aria-hidden` (e.g. a lucide icon at `size-4`). */
  icon: ReactNode;
};

/**
 * A square button that shows only an icon, its label in a tooltip on hover and focus. Only for secondary actions where
 * several text buttons would crowd a row; never the primary action or a lone one (DESIGN.md).
 * Always inside the Tooltip, even disabled, so a pending toggle keeps the same button and its keyboard focus.
 */
// shortcut: icon-only actions show no words on touch (no hover, AIV-P1-319), revisit if pilot recruiters use tablets
export function IconButton({ label, icon, ...props }: IconButtonProps) {
  return (
    <Tooltip content={label}>
      {/* The label names it whenever `aria-label` is left out or undefined. */}
      <Button size="iconOnly" {...props} aria-label={props['aria-label'] ?? label}>
        {icon}
      </Button>
    </Tooltip>
  );
}
