import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { InvoiceDocument, InvoiceEmail, Invoices, VatMasterContract } from '@credalent/billing';
import { createInvoices, createVatMaster } from '@credalent/billing/composition';
import type { Tx } from '@credalent/db';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { invoicePaper } from '@/features/ops/domain/invoicePaper.ts';
import { clock } from './clock';
import { getDb } from './db';
import { invoicePdf } from './invoicePdf';
import { getNotifications } from './notifications';

// Invoices (AIV-P5-046 to AIV-P5-051, AIV-P5-069), built with how a PDF is drawn and how the email is queued. Reads and
// changes go through server/operator.ts, behind the operator policy; no assessment or ranking code reads them (AGENTS.md 1.8).

async function render(document: InvoiceDocument): Promise<Uint8Array> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return invoicePdf(invoicePaper(document, t), t('emails.layout.brand'));
}

/** The email with its PDF, in the action's transaction. Replies go to Credalent's billing address. Nothing with sending off. */
async function queueEmail(tx: Tx, workspaceId: string, email: InvoiceEmail): Promise<void> {
  const outbound = getNotifications();
  const { document } = email;
  if (!outbound || !document.seller) return;
  const name = 'Credalent';
  await outbound.notifications.queueEmail(
    { tx, workspaceId },
    {
      template: 'invoice',
      to: email.to.contactEmail,
      data: {
        kind: email.kind,
        number: document.number ?? '',
        against: document.credits?.number ?? null,
        customer: email.to.legalName,
        // A reminder asks for what is left; an invoice and a credit note have nothing taken off yet.
        total: { amountMinor: document.totalMinor - document.creditedMinor, currency: 'AED' },
        creditedMinor: document.creditedMinor,
        dueOn: document.dueOn ?? '',
        accountName: document.seller.accountName,
        iban: document.seller.iban,
        pdf: Buffer.from(email.pdf).toString('base64'),
      },
      sender: { name, shortName: name, email: document.seller.billingEmail, workspace: name },
      causedBy: email.causedBy,
      ...(email.notBefore && { notBefore: email.notBefore }),
    },
  );
}

let built: Invoices | undefined;
export const getInvoices = (): Invoices =>
  (built ??= createInvoices(
    getDb(),
    createAudit(getDb(), clock),
    {
      render,
      queueEmail,
      // With sending off nothing was queued, so there is nothing that could have left.
      cancelEmail: async (tx, workspaceId, causedBy) =>
        (await getNotifications()?.notifications.cancelQueued({ tx, workspaceId }, causedBy)) ?? true,
    },
    clock,
  ));

let vat: VatMasterContract | undefined;
/** Countries and VAT (AIV-P5-074), read for the rate a customer is billed at. */
export const getVatMaster = (): VatMasterContract =>
  (vat ??= createVatMaster(getDb(), createAudit(getDb(), clock), clock));
