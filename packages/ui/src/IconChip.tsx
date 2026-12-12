import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import type { ChipTone } from './Chip.tsx';
import { Tooltip } from './Tooltip.tsx';

const tones: Record<ChipTone, string> = {
  neutral: 'border-border bg-surface-subtle text-text-2',
  ok: 'border-ok-border bg-ok-bg text-ok-text',
  warn: 'border-warn-border bg-warn-bg text-warn-text',
  err: 'border-err-border bg-err-bg text-err-text',
  info: 'border-info-border bg-info-bg text-info-text',
  ai: 'border-ai-border bg-ai-bg text-ai-text',
};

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
          tones[tone],
          className,
        )}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
