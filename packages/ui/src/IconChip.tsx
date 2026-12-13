import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { chipTones, type ChipTone } from './Chip.tsx';
import { Tooltip } from './Tooltip.tsx';

export type IconChipProps = {
  /** The flag in words: the tooltip and the accessible name, since the pill itself shows only the icon. */
  label: string;
  /** One decorative icon, `aria-hidden`, at `size-3.5`. */
  icon: ReactNode;
  tone?: ChipTone;
  className?: string | undefined;
};

/**
 * A flag as an icon-only tag of one size (26 px), its words in a tooltip, so a row of flags never differs in
 * width by how long its text is. Focusable so the tooltip shows on keyboard focus too.
 */
// shortcut: touch users never see the tooltip (no hover), as for IconButton; revisit if pilot recruiters use tablets
export function IconChip({ label, icon, tone = 'neutral', className }: IconChipProps) {
  return (
    <Tooltip content={label}>
      {/* A button so keyboard focus shows the tooltip (Radix's documented trigger); it has no action. */}
      <button
        type="button"
        aria-label={label}
        className={cx(
          'inline-flex size-6.5 shrink-0 cursor-default items-center justify-center rounded-tag border',
          chipTones[tone],
          className,
        )}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
