'use client';

import { Sales } from '@/features/ops-business/components/Sales.tsx';
import type { SalesView } from '@/features/ops-business/domain/sales.ts';
import { useSalesController } from '@/features/ops-business/hooks/useSalesController.ts';

export function SalesClient({ view }: { view: SalesView }) {
  const { picked, setPicked } = useSalesController(view.month);
  return <Sales view={view} picked={picked} onPick={setPicked} />;
}
