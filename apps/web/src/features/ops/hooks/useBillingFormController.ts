import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  checkBilling,
  valuesOf,
  type BillingField,
  type BillingForm,
  type BillingValues,
  type FieldErrors,
} from '../domain/billingFields.ts';
import type { BillingFormView } from '../domain/invoiceViews.ts';
import type { InvoiceRefusal } from '../domain/invoices.ts';
import { saveDetails, saveSettings } from '../services/invoices.ts';

/** Finance settings, or one customer's billing details (AIV-P5-046): the same short form over its own fields. */
export function useBillingFormController(form: BillingForm): BillingFormView {
  const stored = valuesOf(form);
  const [values, setValues] = useState<BillingValues>(stored);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<InvoiceRefusal | null>(null);
  const [done, setDone] = useState(false);
  const [saving, run] = usePending();
  return {
    kind: form.kind,
    countries: form.kind === 'details' ? form.countries : [],
    values,
    reason,
    errors,
    refusal,
    done,
    saving,
    dirty: Object.entries(stored).some(([field, value]) => values[field as BillingField] !== value),
    onChange: (field: BillingField, value: string) => {
      setValues((now) => ({ ...now, [field]: value }));
      setErrors((now) => ({ ...now, [field]: undefined }));
      setDone(false);
    },
    onReasonChange: (value: string) => {
      setReason(value);
      setErrors((now) => ({ ...now, reason: undefined }));
    },
    onSave: () => {
      const checked = checkBilling(form.kind, values, reason);
      setRefusal(null);
      setErrors(checked.ok ? {} : checked.errors);
      if (!checked.ok) return;
      void run(async () => {
        const work =
          checked.kind === 'settings'
            ? saveSettings({ settings: checked.settings, reason })
            : saveDetails({
                workspaceId: form.kind === 'details' ? form.workspaceId : '',
                details: checked.details,
                reason,
              });
        const result = await work.catch(() => ({ ok: false, error: 'failed' }) as const);
        if (!result.ok) return setRefusal(result.error);
        // As stored: spaces in a TRN or an IBAN are gone, so the form does not read as changed.
        setValues(
          valuesOf(
            checked.kind === 'settings'
              ? { kind: 'settings', stored: checked.settings }
              : { kind: 'details', stored: checked.details },
          ),
        );
        setReason('');
        setDone(true);
      });
    },
  };
}
