'use client';

import { ProblemPage } from '@/features/ops/components/SupportProblems.tsx';
import type { SupportProblemDetail } from '@/features/ops/domain/support.ts';
import { useProblemController } from '@/features/ops/hooks/useProblemControllers.ts';

/** A known problem: its requests, one answer for all of them, and "Mark as fixed" (AIV-P2-189). */
export function ProblemClient({ problem }: { problem: SupportProblemDetail }) {
  return <ProblemPage problem={problem} view={useProblemController(problem)} />;
}
