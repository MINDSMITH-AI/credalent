// The scoring quality alert lines form (AIV-P5-024). Pure: no React, no I/O (ADR-003).
import type { AlertLines } from '@credalent/ops';

export const LINE_KEYS = ['agreementMin', 'overridesMax', 'disputesMax'] as const;
export type LineKey = (typeof LINE_KEYS)[number];
export const LINE_MAX: Record<LineKey, number> = { agreementMin: 100, overridesMax: 100, disputesMax: 1000 };

/** A typed value as a line: a whole number in range, else null. */
export const lineValue = (key: LineKey, text: string): number | null =>
  /^\d{1,4}$/.test(text) && Number(text) <= LINE_MAX[key] ? Number(text) : null;

/** What the form sends: every line valid and at least one changed, else null. */
export function typedLines(current: AlertLines, typed: Record<LineKey, string>): AlertLines | null {
  const next = { ...current };
  for (const key of LINE_KEYS) {
    const value = lineValue(key, typed[key]);
    if (value === null) return null;
    next[key] = value;
  }
  return LINE_KEYS.some((key) => next[key] !== current[key]) ? next : null;
}

export type AlertLinesView = {
  lines: AlertLines;
  canChange: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  typed: Record<LineKey, string>;
  onTyped: (key: LineKey, text: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  done: boolean;
};
