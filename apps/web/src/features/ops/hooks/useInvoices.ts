import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { INVOICES_PAGE, invoiceHref } from '../domain/invoices.ts';
import type { StartInvoiceView } from '../domain/invoiceViews.ts';
import { openInvoiceDraft } from '../services/invoices.ts';

/** The list's filter lives in the URL, so a filtered list can be opened again. */
export function useInvoiceFilter() {
  const router = useRouter();
  return (filter: string) =>
    router.replace((filter === 'all' ? INVOICES_PAGE : `${INVOICES_PAGE}?status=${filter}`) as Route);
}

/** "Create an invoice": pick the customer, then its draft opens with the subscription's lines filled in. */
export function useStartInvoiceController(chosen = ''): StartInvoiceView {
  const router = useRouter();
  const [customer, setCustomer] = useState(chosen);
  const [refusal, setRefusal] = useState<StartInvoiceView['refusal']>(null);
  const [opening, run] = usePending();
  return {
    customer,
    onCustomerChange: (workspaceId) => {
      setCustomer(workspaceId);
      setRefusal(null);
    },
    opening,
    refusal,
    onOpen: () => {
      if (!customer) return setRefusal('required');
      void run(async () => {
        const result = await openInvoiceDraft({ workspaceId: customer }).catch(
          () => ({ ok: false, error: 'failed' }) as const,
        );
        if (result.ok) router.push(invoiceHref({ workspaceId: customer, id: result.value }) as Route);
        else setRefusal(result.error);
      });
    },
  };
}
