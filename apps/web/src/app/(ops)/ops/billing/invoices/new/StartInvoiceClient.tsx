'use client';

import { StartInvoice } from '@/features/ops/components/StartInvoice.tsx';
import { useStartInvoiceController } from '@/features/ops/hooks/useInvoices.ts';

export function StartInvoiceClient({ customers }: { customers: { id: string; name: string }[] }) {
  return <StartInvoice customers={customers} view={useStartInvoiceController()} />;
}
