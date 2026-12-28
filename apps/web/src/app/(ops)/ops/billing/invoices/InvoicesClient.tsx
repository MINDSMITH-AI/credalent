'use client';

import type { ComponentProps } from 'react';
import { InvoicesList } from '@/features/ops/components/InvoicesList.tsx';
import { useInvoiceFilter } from '@/features/ops/hooks/useInvoices.ts';

export function InvoicesClient(props: Omit<ComponentProps<typeof InvoicesList>, 'onFilterChange'>) {
  return <InvoicesList {...props} onFilterChange={useInvoiceFilter()} />;
}
