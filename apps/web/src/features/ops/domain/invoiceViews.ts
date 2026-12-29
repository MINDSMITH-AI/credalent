// What the invoice controllers hand to their components (ADR-003). Types only.
import type { InvoiceDocument, InvoiceRefusal, InvoiceTerms, LineDraft } from './invoices.ts';
import type { BillingField, BillingForm, BillingValues, FieldErrors } from './billingFields.ts';

export type StartInvoiceView = {
  customer: string;
  onCustomerChange: (workspaceId: string) => void;
  opening: boolean;
  refusal: InvoiceRefusal | 'required' | null;
  onOpen: () => void;
};

export type InvoiceDraft = { lines: LineDraft[]; periodFrom: string; periodTo: string; termsDays: InvoiceTerms };
export type InvoiceEditorView = {
  draft: InvoiceDraft;
  /** What the preview shows while typing: its totals are for display, and the server makes them again. */
  document: InvoiceDocument;
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  refusal: InvoiceRefusal | null;
  lineErrors: { name: boolean; quantity: boolean; unit: boolean }[];
  /** A refused save focuses its first invalid field. */
  formRef: { current: HTMLFormElement | null };
  periodError: boolean;
  onLineChange: (key: string, field: 'name' | 'quantity' | 'unit', value: string) => void;
  onAddLine: () => void;
  onRemoveLine: (key: string) => void;
  onPeriodChange: (field: 'periodFrom' | 'periodTo', value: string) => void;
  onTermsChange: (termsDays: InvoiceTerms) => void;
  onCancel: () => void;
  onSave: () => void;
};

export type InvoiceAction = 'send' | 'remind' | 'paid' | 'credit';
export type CreditPreview = { subtotalMinor: number; vatMinor: number; totalMinor: number };
type Confirm = () => Promise<boolean>;
export type InvoiceActionsView = {
  /** The dialog that is open. */
  open: InvoiceAction | null;
  onOpenChange: (action: InvoiceAction) => (open: boolean) => void;
  refusal: InvoiceRefusal | null;
  /** What was last done, for the message that says so. */
  done: InvoiceAction | 'undo' | null;
  onSend: Confirm;
  onRemind: Confirm;
  paid: {
    paidOn: string;
    reference: string;
    today: string;
    ready: boolean;
    onPaidOnChange: (day: string) => void;
    onReferenceChange: (text: string) => void;
    onConfirm: Confirm;
  };
  credit: {
    /** As typed, by line id. */
    quantities: Record<string, string>;
    all: boolean;
    reason: string;
    preview: CreditPreview | null;
    previewing: boolean;
    ready: boolean;
    onQuantityChange: (lineId: string, value: string) => void;
    onAllChange: (all: boolean) => void;
    onReasonChange: (text: string) => void;
    onPreview: () => void;
    onConfirm: Confirm;
  };
  undo: { offered: boolean; pending: boolean; onUndo: () => void };
};

export type BillingFormView = {
  kind: BillingForm['kind'];
  /** The countries to bill a customer in; none on the finance settings. */
  countries: { key: string; label: string }[];
  values: BillingValues;
  reason: string;
  errors: FieldErrors;
  refusal: InvoiceRefusal | null;
  done: boolean;
  saving: boolean;
  dirty: boolean;
  onChange: (field: BillingField, value: string) => void;
  onReasonChange: (value: string) => void;
  onSave: () => void;
};
