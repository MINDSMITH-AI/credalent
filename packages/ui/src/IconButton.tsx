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
 * A square button that shows only an icon, its label in a tooltip on hover and focus. For secondary row actions where
 * several text buttons would crowd the row. A disabled one has no tooltip: a disabled control takes no hover or focus.
 */
export function IconButton({ label, icon, disabled, ...props }: IconButtonProps) {
  const button = (
    <Button size="iconOnly" aria-label={label} disabled={disabled} {...props}>
      {icon}
    </Button>
  );
  return disabled ? button : <Tooltip content={label}>{button}</Tooltip>;
}
