'use client';

import { DecisionDayForm } from '@/features/ops-business/components/DecisionDayForm.tsx';
import { useDecisionDayController } from '@/features/ops-business/hooks/useDecisionDayController.ts';

export function DecisionDayClient({ current }: { current: string | null }) {
  return <DecisionDayForm {...useDecisionDayController(current)} />;
}
