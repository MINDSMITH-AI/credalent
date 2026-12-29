'use client';

import { AlertLinesCard } from '@/features/ops/components/AlertLines.tsx';
import { useAlertLinesController } from '@/features/ops/hooks/useAlertLinesController.ts';
import type { AlertLines } from '@credalent/ops';

export function AlertLinesClient({ lines, canChange }: { lines: AlertLines; canChange: boolean }) {
  return <AlertLinesCard {...useAlertLinesController(lines, canChange)} />;
}
