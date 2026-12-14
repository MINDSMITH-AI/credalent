import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type ChipTone = 'neutral' | 'ink' | 'ok' | 'warn' | 'err' | 'info' | 'ai';

/** Each tone's border, ground and text; IconChip draws the same tones. */
export const chipTones: Record<ChipTone, string> = {
  neutral: 'border-border bg-surface-subtle text-text-2',
  // An ink outline that marks without a status colour: Simple mode's top pick (DESIGN.md); always with its words.
  ink: 'border-text bg-surface text-text',
  ok: 'border-ok-border bg-ok-bg text-ok-text',
  warn: 'border-warn-border bg-warn-bg text-warn-text',
  err: 'border-err-border bg-err-bg text-err-text',
  info: 'border-info-border bg-info-bg text-info-text',
  ai: 'border-ai-border bg-ai-bg text-ai-text',
};

export type ChipProps = {
  children: ReactNode;
  tone?: ChipTone;
  /** A decorative icon before the word, drawn at 14px; the word carries the meaning. */
  icon?: ReactNode;
  /** For layout (margin, grid placement), not for size or colour. */
  className?: string | undefined;
};

/** A tag for a flag ("Applied to 5 roles"). Credalent Blue .cr-chip: tag radius, 12 px bold. `ai` is for the assistant's suggestions only. */
export function Chip({ children, tone = 'neutral', icon, className }: ChipProps) {
  return (
    <span
      className={cx(
        // One line always (AIV-P1-530): the column or line around a chip makes room for it.
        // shortcut: a long chip may overflow a narrow cell at phone width; allow wrapping there when a screen shows it.
        'inline-flex min-h-6.5 items-center whitespace-nowrap gap-1.5 rounded-tag border px-2.25 py-1.25 text-chip [&>svg]:size-3.5',
        chipTones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export type StatusBadgeStatus = 'supported' | 'needsValidation' | 'contradiction' | 'informational';

const glyph = (path: string) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    className="size-3.5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
  >
    <path d={path} />
  </svg>
);

// DESIGN.md status chip: Supported (ok), Needs validation (warn), Contradiction (err), Informational (info).
const statuses: Record<StatusBadgeStatus, { tone: ChipTone; icon: ReactNode }> = {
  supported: { tone: 'ok', icon: glyph('m3.5 8.5 3 3 6-7') },
  needsValidation: { tone: 'warn', icon: glyph('M8 2.5 14 13H2zM8 6.5v3m0 1.75v.25') },
  contradiction: { tone: 'err', icon: glyph('m4.5 4.5 7 7m0-7-7 7') },
  informational: { tone: 'info', icon: glyph('M8 7v4.5M8 4.5v.25M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0') },
};

export type StatusBadgeProps = {
  status: StatusBadgeStatus;
  /** The word, from i18n, e.g. "Needs validation". Always shown: colour never carries the status alone. */
  label: string;
  className?: string;
};

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const { tone, icon } = statuses[status];
  return (
    <Chip tone={tone} icon={icon} className={className}>
      {label}
    </Chip>
  );
}

export type ReviewStatus = 'interview' | 'verifyFirst' | 'maybe' | 'moreEvidence';

// AIV-P1-385: the four review states each have their own icon (check, magnifier, question mark, plus), so no two read
// alike. Interview is ok, Verify first info; Maybe and Needs more evidence stay neutral: thin evidence is a gap to
// close, never a warning or a rejection (AGENTS.md 1.5, 1.6).
const reviews: Record<ReviewStatus, { tone: ChipTone; icon: ReactNode }> = {
  interview: { tone: 'ok', icon: glyph('m3.5 8.5 3 3 6-7') },
  verifyFirst: { tone: 'info', icon: glyph('M7 12A5 5 0 1 1 7 2a5 5 0 0 1 0 10m3.5-1.5L14 14') },
  maybe: { tone: 'neutral', icon: glyph('M6 6.2a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M8 12v.25') },
  moreEvidence: { tone: 'neutral', icon: glyph('M8 3v10M3 8h10') },
};

export type ReviewBadgeProps = {
  review: ReviewStatus;
  /** The word, from i18n, with any count: always shown, so the state never rests on icon or colour alone. */
  label: string;
  className?: string;
};

/** The one chip for a candidate's review state, in ranking, compare, the profile, the pack and the Desk. */
export function ReviewBadge({ review, label, className }: ReviewBadgeProps) {
  const { tone, icon } = reviews[review];
  return (
    <Chip tone={tone} icon={icon} className={className}>
      {label}
    </Chip>
  );
}
