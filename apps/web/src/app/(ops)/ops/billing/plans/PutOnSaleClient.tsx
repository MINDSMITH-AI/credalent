'use client';

import { PutOnSale } from '@/features/ops/components/PutOnSale.tsx';
import { usePutOnSaleController } from '@/features/ops/hooks/usePutOnSaleController.ts';

export function PutOnSaleClient({
  planId,
  name,
  onDone,
}: {
  planId: string;
  name: string;
  onDone: (name: string) => void;
}) {
  return <PutOnSale {...usePutOnSaleController(planId, name, onDone)} />;
}
