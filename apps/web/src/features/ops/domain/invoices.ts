// Invoices in the console (AIV-P5-046 to AIV-P5-051, AIV-P5-053, AIV-P5-069). Pure: no React, no I/O (ADR-003).
import {
  billingDetailsSchema,
  financeSettingsSchema,
  INVOICE_TERMS,
  dueOn,
  InvoiceError,
  MAX_LINE_NAME,
  MAX_LINES,
  MAX_QUANTITY,
  MAX_UNIT_MINOR,
  PRINTABLE,
  printed,
  SubscriptionError,
  type BillingDetails,
  type FinanceSettings,
  type InvoiceDocument,
  type InvoiceErrorCode,
  type InvoiceRow,
  type InvoiceTerms,
  type SubscriptionErrorCode,
  type VatTreatmentKind,
} from '@credalent/billing';
import { defaultLocale, formatExactMoney } from '@credalent/i18n';
import { z } from 'zod';
import { aedText, filsOf } from '../../ops-business/domain/monthForm.ts';

export {
  aedText,
  MAX_QUANTITY,
  MAX_UNIT_MINOR,
  billingDetailsSchema,
  filsOf,
  financeSettingsSchema,
  INVOICE_TERMS,
  InvoiceError,
  MAX_LINE_NAME,
};
export { dueOn, PRINTABLE, printed, SubscriptionError };
export type { BillingDetails, FinanceSettings, InvoiceDocument, InvoiceTerms };

export const INVOICES_PAGE = '/ops/billing/invoices';
/** Opaque ids only, never the number or a name (AGENTS.md 1.2). The workspace's id scopes the read (ADR-005). */
export const invoiceHref = ({ workspaceId, id }: { workspaceId: string; id: string }) =>
  `${INVOICES_PAGE}/${workspaceId}/${id}` as const;
export const invoicePdfHref = (invoice: { workspaceId: string; id: string }) => `${invoiceHref(invoice)}/pdf` as const;
export const billingDetailsHref = (workspaceId: string) => `/ops/billing/details/${workspaceId}` as const;

/** Where a customer is billed and how VAT applies there today; the treatment is null while no rule is in force. */
export type CustomerVat = { country: string; treatment: VatTreatmentKind | null; rateBp: number | null };

/** An invoice with its customer's workspace name. */
export type InvoiceListRow = InvoiceRow & { customer: string };

/** What the list and the page say an invoice is: overdue is read from the due day, never stored. */
export type InvoiceState = 'draft' | 'sent' | 'overdue' | 'paid' | 'credit_note';
export const stateOf = (row: Pick<InvoiceRow, 'kind' | 'status' | 'overdueDays'>): InvoiceState =>
  row.kind === 'credit_note' ? 'credit_note' : row.overdueDays > 0 ? 'overdue' : row.status;

export const INVOICE_FILTERS = ['all', 'draft', 'sent', 'overdue', 'paid', 'credit_note'] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];
export const filterOf = (value: unknown): InvoiceFilter => INVOICE_FILTERS.find((f) => f === value) ?? 'all';
export const filtered = <R extends InvoiceListRow>(rows: readonly R[], filter: InvoiceFilter) =>
  rows.filter((row) => filter === 'all' || stateOf(row) === filter);

export type InvoiceTiles = {
  issued: { minor: number; count: number } | null;
  overdue: { minor: number; count: number; customer: string; days: number } | null;
  drafts: number | null;
  /** Of what was paid in the last six months, the share paid by its due day, from 0 to 1. */
  onTime: number | null;
};

/** The day six months before `today`, near enough for a share: the same day number, six months back. */
const sixMonthsBefore = (today: string) => {
  const [year = 0, month = 0, day = 0] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 7, day)).toISOString().slice(0, 10);
};

/** The month before `today`'s, `YYYY-MM`: the last whole one, which is what "Issued in" counts. */
export const lastMonth = (today: string) => {
  const [year = 0, month = 0] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
};

/** The four tiles, in whole fils. Every one is null, "Not yet available", until there is something to count. */
export function invoiceTiles(rows: readonly InvoiceListRow[], today: string): InvoiceTiles {
  const invoices = rows.filter((row) => row.kind === 'invoice');
  if (invoices.length === 0) return { issued: null, overdue: null, drafts: null, onTime: null };
  const sum = (some: readonly InvoiceListRow[]) => some.reduce((n, row) => n + row.totalMinor - row.creditedMinor, 0);
  // A draft has no issue day, so it is never counted as issued.
  const issued = invoices.filter((row) => row.issuedOn?.startsWith(lastMonth(today)));
  const late = invoices.filter((row) => row.overdueDays > 0).toSorted((a, b) => b.overdueDays - a.overdueDays);
  const from = sixMonthsBefore(today);
  const paid = invoices.filter((row) => row.paidOn !== null && row.paidOn >= from);
  return {
    issued: { minor: issued.reduce((n, row) => n + row.totalMinor, 0), count: issued.length },
    overdue: {
      minor: sum(late),
      count: late.length,
      customer: late[0]?.customer ?? '',
      days: late[0]?.overdueDays ?? 0,
    },
    drafts: invoices.filter((row) => row.status === 'draft').length,
    onTime:
      paid.length === 0 ? null : paid.filter((row) => (row.paidOn ?? '') <= (row.dueOn ?? '')).length / paid.length,
  };
}

/** "AED 1,450.00": every amount of an invoice, where digits line up. */
export const aed = (amountMinor: number) => formatExactMoney({ amountMinor, currency: 'AED' }, defaultLocale);

/** Noon, so the day is the same in every time zone it is written in. */
export const atNoon = (day: string) => new Date(`${day}T12:00:00Z`);

// What the browser may send. No amount but a hand-written line's own price: every total is made on the server.
const ref = { workspaceId: z.uuid(), id: z.uuid() };
export const startInvoiceSchema = z.object({ workspaceId: z.uuid() });
export const saveInvoiceSchema = z.object({
  ...ref,
  version: z.iso.datetime(),
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(MAX_LINE_NAME),
        quantity: z.int().min(1).max(MAX_QUANTITY),
        unitMinor: z.int().min(0).max(MAX_UNIT_MINOR),
      }),
    )
    .max(MAX_LINES),
  periodFrom: z.iso.date(),
  periodTo: z.iso.date(),
  termsDays: z.literal(INVOICE_TERMS),
});
export type SaveInvoiceRequest = z.input<typeof saveInvoiceSchema>;
export const invoiceRefSchema = z.object(ref);
export type InvoiceRef = z.input<typeof invoiceRefSchema>;
export const invoiceActionSchema = z.object({ ...ref, requestKey: z.uuid() });
/** With the version it was confirmed on: a send, a reminder and a credit note go to the contact that was shown. */
export const sendInvoiceSchema = invoiceActionSchema.extend({ version: z.iso.datetime() });
export const markPaidSchema = invoiceActionSchema.extend({ paidOn: z.iso.date(), reference: z.string().max(100) });
export const creditChoiceSchema = z.object({
  ...ref,
  choice: z.union([
    z.literal('all'),
    z.array(z.object({ lineId: z.uuid(), quantity: z.int().min(1).max(MAX_QUANTITY) })).max(MAX_LINES * 2),
  ]),
});
export type CreditChoiceRequest = z.input<typeof creditChoiceSchema>;
export const creditSchema = creditChoiceSchema.extend({
  requestKey: z.uuid(),
  version: z.iso.datetime(),
  reason: z.string().max(500),
  totalMinor: z.int().min(0),
});
export const saveSettingsSchema = z.object({ settings: financeSettingsSchema, reason: z.string().max(500) });
export const saveDetailsSchema = z.object({
  workspaceId: z.uuid(),
  details: billingDetailsSchema,
  reason: z.string().max(500),
});

/** A refusal's code; `rate_changed`: the VAT rate moved, so the total is new and must be looked at again. */
export type InvoiceRefusal = InvoiceErrorCode | SubscriptionErrorCode | 'rate_changed' | 'failed';
export type InvoiceResult<T = void> = { ok: true; value: T } | { ok: false; error: InvoiceRefusal };

/** A hand-written line as typed. `key` is the browser's own, to keep a row's focus. */
export type LineDraft = { key: string; name: string; quantity: string; unit: string };
const wholeOf = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : null);
/** Each part of a typed line, null while it is not one. */
function readLine({ name: typed, quantity, unit }: Pick<LineDraft, 'name' | 'quantity' | 'unit'>) {
  const name = printed(typed);
  const count = wholeOf(quantity);
  const unitMinor = filsOf(unit);
  return {
    name: name && PRINTABLE.test(name) ? name : null,
    quantity: count && count <= MAX_QUANTITY ? count : null,
    unitMinor: unitMinor !== null && unitMinor <= MAX_UNIT_MINOR ? unitMinor : null,
  };
}
/** A typed line's amounts, or null while it is not one yet. The server checks it again. */
export function lineOf(draft: Pick<LineDraft, 'name' | 'quantity' | 'unit'>) {
  const { name, quantity, unitMinor } = readLine(draft);
  return name && quantity && unitMinor !== null ? { name, quantity, unitMinor } : null;
}
/** Which fields of a typed line are wrong. */
export function lineProblems(draft: Pick<LineDraft, 'name' | 'quantity' | 'unit'>) {
  const read = readLine(draft);
  return { name: read.name === null, quantity: read.quantity === null, unit: read.unitMinor === null };
}

export const SETTINGS_FIELDS = ['legalName', 'address', 'trn', 'accountName', 'iban', 'billingEmail'] as const;
export const DETAILS_FIELDS = ['legalName', 'address', 'countryKey', 'trn', 'contactName', 'contactEmail'] as const;
