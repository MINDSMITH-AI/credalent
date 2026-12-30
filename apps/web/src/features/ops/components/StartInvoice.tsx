'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, Field, FormFooter, Select } from '@credalent/ui';
import Link from 'next/link';
import type { StartInvoiceView } from '../domain/invoiceViews.ts';
import { InvoiceRefusalText } from './InvoiceActions.tsx';

/**
 * "1. Customer" of A-InvoiceNew, as its own short step: the draft is then stored, so its lines and totals are the server's
 * from the start. A select in place of the artboard's two buttons: there are more than two customers.
 */
export function StartInvoice({
  customers,
  view,
}: {
  customers: { id: string; name: string }[];
  view: StartInvoiceView;
}) {
  const t = useTranslations('ops.invoices.start');
  const { refusal } = view;
  return (
    <form
      className="flex max-w-3xl flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        view.onOpen();
      }}
    >
      <Card>
        <Field label={t('customer')} help={t('hint')} error={refusal === 'required' && t('required')}>
          {(control) => (
            <Select {...control} value={view.customer} onChange={(e) => view.onCustomerChange(e.target.value)}>
              <option value="">{t('choose')}</option>
              {customers.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Card>
      <InvoiceRefusalText refusal={refusal === 'required' ? null : refusal} />
      <FormFooter
        cancel={
          <Link href="/ops/billing/invoices" className={buttonClassName('ghost')}>
            {t('cancel')}
          </Link>
        }
        main={
          <Button type="submit" variant="primary" disabled={view.opening}>
            {t(view.opening ? 'opening' : 'open')}
          </Button>
        }
      />
    </form>
  );
}
