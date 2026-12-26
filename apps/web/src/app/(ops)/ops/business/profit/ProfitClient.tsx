'use client';

import { Profit } from '@/features/ops-business/components/Profit.tsx';
import type { ShownMonth } from '@/features/ops-business/domain/book.ts';
import type { ProfitView } from '@/features/ops-business/domain/profit.ts';
import { useMonthFormController } from '@/features/ops-business/hooks/useMonthFormController.ts';

export function ProfitClient({ view, months, today }: { view: ProfitView; months: ShownMonth[]; today: string }) {
  return <Profit view={view} form={useMonthFormController(months, today)} />;
}
