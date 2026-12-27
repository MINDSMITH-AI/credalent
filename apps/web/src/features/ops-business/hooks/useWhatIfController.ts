import { useState } from 'react';
import { reasonReady } from '@/features/ops/domain/workspaces.ts';
import { addMonths } from '../domain/months.ts';
import {
  goalsFor,
  preset,
  project,
  type Line,
  type Lines,
  type Preset,
  type WhatIfProps,
  type WhatIfView,
} from '../domain/whatIf.ts';
import { saveWhatIfGoals } from '../services/saveWhatIfGoals.ts';

/** The moved lines live on this screen only; only "Use as goals", once confirmed with a reason, saves anything. */
export function useWhatIfController(view: WhatIfView): WhatIfProps {
  const [lines, setLines] = useState<Lines>(view.defaults);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState(false);
  const goals = goalsFor(view, lines);
  const move = (next: Lines) => {
    setLines(next);
    setSaved(false);
  };
  return {
    view,
    lines,
    projection: project(view, lines),
    onLine: (line: Line, value: number) => move({ ...lines, [line]: value }),
    onPreset: (name: Preset) => move(preset(view, name)),
    onStartAgain: () => move(view.defaults),
    goals,
    goalsMonth: addMonths(view.month, 1),
    open,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (next) setReason('');
    },
    reason,
    onReasonChange: setReason,
    canConfirm: goals !== null && reasonReady(reason),
    onConfirm: async () => {
      if (!goals) return;
      await saveWhatIfGoals({ goals, reason });
      setOpen(false);
      setSaved(true);
    },
    saved,
  };
}
