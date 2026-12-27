'use server';

// Invoices (AIV-P5-046 to AIV-P5-051, AIV-P5-069). Operators only: server/invoices.ts refuses anyone else with a 403, and
// answers not found while the pilot runs. The browser never sends a total: each is made again from what is stored.
import { revalidatePath } from 'next/cache';
import {
  issueCreditNote,
  markInvoicePaid,
  platformOperator,
  previewCreditNote,
  remindInvoice,
  saveBillingDetails,
  saveFinanceSettings,
  saveInvoice,
  sendInvoice,
  startInvoice,
  undoInvoiceSend,
} from '@/server/operator';
import {
  billingDetailsHref,
  creditChoiceSchema,
  creditSchema,
  InvoiceError,
  invoiceActionSchema,
  invoiceHref,
  invoiceRefSchema,
  INVOICES_PAGE,
  markPaidSchema,
  saveDetailsSchema,
  saveInvoiceSchema,
  saveSettingsSchema,
  sendInvoiceSchema,
  startInvoiceSchema,
  SubscriptionError,
  type InvoiceRef,
  type InvoiceResult,
} from '../domain/invoices.ts';

/** An expected refusal comes back as its code; anything else is a failure the page names. */
const answered = async <T>(work: () => Promise<T>): Promise<InvoiceResult<T>> => {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof InvoiceError || error instanceof SubscriptionError) return { ok: false, error: error.code };
    throw error;
  }
};
/** As `answered`, and the invoice's page and the list are read again. */
const changed = async <T>(ref: InvoiceRef, work: () => Promise<T>): Promise<InvoiceResult<T>> => {
  const result = await answered(work);
  revalidatePath(invoiceHref(ref));
  revalidatePath(INVOICES_PAGE);
  return result;
};

/** The customer's draft, made when it has none: its page's id. */
export async function openInvoiceDraft(input: unknown): Promise<InvoiceResult<string>> {
  await platformOperator('subscription.change');
  const { workspaceId } = startInvoiceSchema.parse(input);
  return answered(() => startInvoice(workspaceId));
}

export async function saveInvoiceDraft(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = saveInvoiceSchema.parse(input);
  return changed(fields, () => saveInvoice(fields));
}

export async function sendInvoiceToContact(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = sendInvoiceSchema.parse(input);
  const result = await changed(fields, () => sendInvoice(fields));
  if (!result.ok) return result;
  return result.value === 'rate_changed' ? { ok: false, error: 'rate_changed' } : { ok: true, value: undefined };
}

export async function undoSend(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const ref = invoiceRefSchema.parse(input);
  return changed(ref, () => undoInvoiceSend(ref));
}

export async function sendReminder(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = invoiceActionSchema.parse(input);
  return changed(fields, () => remindInvoice(fields));
}

export async function markPaid(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = markPaidSchema.parse(input);
  return changed(fields, () => markInvoicePaid(fields));
}

/** What a credit note would take back, worked out from the stored lines. Writes nothing. */
export async function previewCredit(
  input: unknown,
): Promise<InvoiceResult<{ subtotalMinor: number; vatMinor: number; totalMinor: number }>> {
  await platformOperator('subscription.change');
  const fields = creditChoiceSchema.parse(input);
  return answered(async () => {
    const { subtotalMinor, vatMinor, totalMinor } = await previewCreditNote(fields);
    return { subtotalMinor, vatMinor, totalMinor };
  });
}

export async function issueCredit(input: unknown): Promise<InvoiceResult<string>> {
  await platformOperator('subscription.change');
  const fields = creditSchema.parse(input);
  return changed(fields, () => issueCreditNote(fields));
}

export async function saveSettings(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = saveSettingsSchema.parse(input);
  const result = await answered(() => saveFinanceSettings(fields));
  revalidatePath('/ops/billing/settings');
  return result;
}

export async function saveDetails(input: unknown): Promise<InvoiceResult> {
  await platformOperator('subscription.change');
  const fields = saveDetailsSchema.parse(input);
  const result = await answered(() => saveBillingDetails(fields));
  revalidatePath(billingDetailsHref(fields.workspaceId));
  return result;
}
