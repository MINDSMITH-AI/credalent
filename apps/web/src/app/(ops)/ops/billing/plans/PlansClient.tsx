'use client';

import { PlansList, type PlanRow } from '@/features/ops/components/PlansList.tsx';
import { usePlansController } from '@/features/ops/hooks/usePlansController.ts';
import type { ReactNode } from 'react';

export function PlansClient({ rows, create }: { rows: PlanRow[]; create: ReactNode }) {
  return <PlansList rows={rows} create={create} {...usePlansController()} />;
}
