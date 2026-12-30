'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  Field,
  FormFooter,
  Input,
  Select,
  SuccessBanner,
  Textarea,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { fieldsOf, inUae, type BillingField } from '../domain/billingFields.ts';
import type { BillingFormView } from '../domain/invoiceViews.ts';
import { InvoiceRefusalText } from './InvoiceActions.tsx';

const MAX: Partial<Record<BillingField, number>> = {
  address: 400,
  contactName: 120,
  contactEmail: 254,
  billingEmail: 254,
};

/**
 * Finance settings and a customer's billing details (AIV-P5-046). No artboard draws either (the ticket's own deviation):
 * the fields are what A-InvoiceNew prints as From, Pay by bank transfer and Bill to, and the country that decides the
 * VAT (AIV-P5-074), from the live countries of the VAT master. Cancel and Save in the bottom bar,
 * as every console form, in place of the ticket's Preview step: what is typed is what is stored.
 */
export function BillingForm({ view, cancelHref }: { view: BillingFormView; cancelHref: string }) {
  const { kind, values, errors } = view;
  const t = useTranslations(`ops.invoices.${kind}`);
  const label = t as (key: string) => string;
  const s = useTranslations('ops.invoices.settings');
  const e = useTranslations('ops.invoices.errors');
  const uae = inUae(values);
  return (
    <form
      className="flex max-w-3xl flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        view.onSave();
      }}
    >
      <Card>
        <div className="flex flex-col gap-4">
          {fieldsOf(kind).map((field) => (
            <Field
              key={field}
              label={label(field === 'countryKey' ? 'country' : field === 'trn' && !uae ? 'taxNumber' : field)}
              help={
                field === 'countryKey'
                  ? label('countryHint')
                  : field === 'trn' && label(uae ? 'trnHint' : 'taxNumberHint')
              }
              error={errors[field] && e(errors[field])}
            >
              {(control) =>
                field === 'address' ? (
                  <Textarea
                    {...control}
                    rows={3}
                    maxLength={MAX.address}
                    value={values.address ?? ''}
                    onChange={(event) => view.onChange(field, event.target.value)}
                  />
                ) : field === 'countryKey' ? (
                  <Select
                    {...control}
                    value={values.countryKey ?? ''}
                    onChange={(event) => view.onChange(field, event.target.value)}
                  >
                    {view.countries.map(({ key, label: name }) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    {...control}
                    type={field.endsWith('Email') ? 'email' : 'text'}
                    maxLength={MAX[field] ?? 200}
                    placeholder={kind === 'settings' ? s('empty') : undefined}
                    value={values[field] ?? ''}
                    onChange={(event) => view.onChange(field, event.target.value)}
                  />
                )
              }
            </Field>
          ))}
          <Field label={s('reason')} help={s('reasonHint')} error={errors.reason && e(errors.reason)}>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                maxLength={500}
                value={view.reason}
                onChange={(event) => view.onReasonChange(event.target.value)}
              />
            )}
          </Field>
        </div>
      </Card>
      <SuccessBanner>{view.done && label('done')}</SuccessBanner>
      <InvoiceRefusalText refusal={view.refusal} />
      <FormFooter
        note={s('sent')}
        unsaved={view.dirty && s('unsaved')}
        cancel={
          <Link href={cancelHref as Route} className={buttonClassName('ghost')}>
            {s('cancel')}
          </Link>
        }
        main={
          <Button type="submit" variant="primary" disabled={view.saving}>
            {s(view.saving ? 'saving' : 'save')}
          </Button>
        }
      />
    </form>
  );
}
