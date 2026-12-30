'use client';

import { StartInvoice } from '@/features/ops/components/StartInvoice.tsx';
import { useStartInvoiceController } from '@/features/ops/hooks/useInvoices.ts';

export function StartInvoiceClient({
  customers,
  chosen = '',
}: {
  customers: { id: string; name: string }[];
  chosen?: string;
}) {
  return <StartInvoice customers={customers} view={useStartInvoiceController(chosen)} />;
}
