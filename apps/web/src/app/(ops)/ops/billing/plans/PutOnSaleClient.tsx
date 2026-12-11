'use client';

import { PutOnSale } from '@/features/ops/components/PutOnSale.tsx';
import { usePutOnSaleController } from '@/features/ops/hooks/usePutOnSaleController.ts';

export function PutOnSaleClient({ planId, name }: { planId: string; name: string }) {
  return <PutOnSale {...usePutOnSaleController(planId, name)} />;
}
