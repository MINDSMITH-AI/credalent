import type { AlertLines } from '@credalent/ops';
import { useState } from 'react';
import { LINE_KEYS, typedLines, type AlertLinesView, type LineKey } from '../domain/alertLines.ts';
import { reasonReady } from '../domain/workspaces.ts';
import { saveAlertLines } from '../services/alertLines.ts';

const asTyped = (lines: AlertLines) =>
  Object.fromEntries(LINE_KEYS.map((k) => [k, String(lines[k])])) as Record<LineKey, string>;

/** Changing the alert lines (AIV-P5-024): nothing is sent until Confirm, with a reason. */
export function useAlertLinesController(lines: AlertLines, canChange: boolean): AlertLinesView {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(() => asTyped(lines));
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const next = typedLines(lines, typed);
  return {
    lines,
    canChange,
    open,
    onOpenChange: (to) => {
      setOpen(to);
      if (!to) return;
      setTyped(asTyped(lines));
      setReason('');
      setDone(false);
    },
    typed,
    onTyped: (key, text) => setTyped((was) => ({ ...was, [key]: text })),
    reason,
    onReasonChange: setReason,
    canConfirm: next !== null && reasonReady(reason),
    onConfirm: async () => {
      if (!next) return;
      await saveAlertLines({ lines: next, reason });
      setOpen(false);
      setDone(true);
    },
    done,
  };
}
