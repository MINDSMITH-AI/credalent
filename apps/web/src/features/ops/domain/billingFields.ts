// The two forms an invoice's From and Bill to come from (AIV-P5-046). Pure: typed text to the stored details and back.
import { reasonReady } from './workspaces.ts';
import {
  billingDetailsSchema,
  DETAILS_FIELDS,
  financeSettingsSchema,
  PRINTABLE,
  printed,
  SETTINGS_FIELDS,
  type BillingDetails,
  type FinanceSettings,
} from './invoices.ts';

export type BillingField = (typeof SETTINGS_FIELDS)[number] | (typeof DETAILS_FIELDS)[number];
export type FieldError = 'required' | 'country' | 'trn' | 'iban' | 'email' | 'letters' | 'tooLong' | 'reason';
export type FieldErrors = { [F in BillingField | 'reason']?: FieldError | undefined };
export type BillingForm =
  | { kind: 'settings'; stored: FinanceSettings | null }
  | {
      kind: 'details';
      workspaceId: string;
      stored: BillingDetails | null;
      /** Where a customer can be billed: the live countries of the VAT master, and its own even once retired. */
      countries: { key: string; label: string }[];
    };
export type BillingValues = Partial<Record<BillingField, string>>;

export const fieldsOf = (kind: BillingForm['kind']): readonly BillingField[] =>
  kind === 'settings' ? SETTINGS_FIELDS : DETAILS_FIELDS;
// A customer with no details yet is billed as in the UAE, so the form starts there.
export const valuesOf = ({ kind, stored }: Pick<BillingForm, 'kind' | 'stored'>): BillingValues =>
  Object.fromEntries(
    fieldsOf(kind).map((field) => [
      field,
      (stored as Record<string, string | null> | null)?.[field] ?? (field === 'countryKey' ? 'ae' : ''),
    ]),
  );

/** Only a UAE tax number has a fixed form; the finance settings have no country, because Credalent's own is the UAE. */
export const inUae = ({ countryKey }: BillingValues) => countryKey === undefined || countryKey === 'ae';

const errorOf = (field: BillingField, text: string, uae: boolean): FieldError => {
  if (text.trim() === '') return 'required';
  if (field === 'countryKey') return 'country';
  if (field === 'iban' || (field === 'trn' && uae)) return field;
  if (field === 'billingEmail' || field === 'contactEmail') return 'email';
  return PRINTABLE.test(printed(text)) ? 'tooLong' : 'letters';
};

type Checked =
  | { ok: false; errors: FieldErrors }
  | { ok: true; kind: 'settings'; settings: FinanceSettings }
  | { ok: true; kind: 'details'; details: BillingDetails };
/** The server's own schemas, read in the browser for the field to mark; the server checks again. */
export function checkBilling(kind: BillingForm['kind'], values: BillingValues, reason: string): Checked {
  const parsed =
    kind === 'settings'
      ? financeSettingsSchema.safeParse(values)
      : billingDetailsSchema.safeParse({ ...values, trn: values.trn?.trim() ? values.trn : null });
  const errors: FieldErrors = reasonReady(reason) ? {} : { reason: 'reason' };
  for (const issue of parsed.error?.issues ?? []) {
    const field = issue.path[0] as BillingField;
    errors[field] ??= errorOf(field, values[field] ?? '', inUae(values));
  }
  if (!parsed.success || Object.keys(errors).length > 0) return { ok: false, errors };
  return kind === 'settings'
    ? { ok: true, kind, settings: parsed.data as FinanceSettings }
    : { ok: true, kind, details: parsed.data as BillingDetails };
}
