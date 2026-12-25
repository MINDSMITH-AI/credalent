'use client';

import { EvalResults } from '@/features/ops/components/EvalResults.tsx';
import type { EvalView } from '@/features/ops/domain/evalResults.ts';
import { useEvalTableController } from '@/features/ops/hooks/useEvalTableController.ts';

export function EvalClient({ view }: { view: EvalView }) {
  return <EvalResults view={view} table={useEvalTableController(view.rows)} />;
}
