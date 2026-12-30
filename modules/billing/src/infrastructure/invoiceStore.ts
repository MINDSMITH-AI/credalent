import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { lockInTransaction } from '@credalent/db/with-workspace';
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { InvoiceStore, StoredInvoice } from '../application/invoices.ts';
import type { BillingDetails, FinanceSettings } from '../domain/billingDetails.ts';
import type { StoredLine } from '../domain/invoice.ts';
import { VAT_COUNTRY } from '../domain/workspaceSubscription.ts';
import {
  billingDetails,
  financeSettings,
  invoice,
  invoiceLine,
  invoiceSeries,
  vatRule,
  vatVersion,
  workspaceSubscription,
} from './schema.ts';
import { workspaceSubscriptionStore } from './subscriptionStore.ts';
import { usageStore } from './usageStore.ts';

// Everything but the PDF, which only `pdf` reads.
const { pdf: _pdf, ...columns } = getTableColumns(invoice);

/** One workspace's invoices over a transaction scoped to it; the audit write joins that transaction. */
export function invoiceStore(
  tx: Tx,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  workspaceId: string,
): InvoiceStore {
  const mine = eq(invoice.workspaceId, workspaceId);

  // SAFETY: the drafts of a deleted subscription are hidden with it (AIV-P2-240): every read of one goes through `list`.
  const notDeleted = or(
    isNull(invoice.subscriptionId),
    notInArray(
      invoice.subscriptionId,
      tx
        .select({ id: workspaceSubscription.id })
        .from(workspaceSubscription)
        .where(isNotNull(workspaceSubscription.deletedAt)),
    ),
  );

  // shortcut: reads all of one customer's invoices, at most a few dozen a year; read one by id past a few hundred.
  async function list(): Promise<StoredInvoice[]> {
    // Published rules never change (vat_frozen_check), so the version an invoice stores says how it was billed.
    const rows = await tx
      .select({ ...columns, vatTreatment: vatRule.treatment })
      .from(invoice)
      .innerJoin(vatVersion, eq(vatVersion.id, invoice.vatVersionId))
      .innerJoin(vatRule, eq(vatRule.version, vatVersion.version))
      .where(and(mine, notDeleted))
      .orderBy(desc(invoice.createdAt), desc(invoice.id));
    const total = (row: (typeof rows)[number]) => row.subtotalMinor + row.vatMinor;
    return rows.map((row) => {
      const notes = rows.filter((note) => note.creditsInvoiceId === row.id && note.number !== null).toReversed();
      const credited = rows.find((other) => other.id === row.creditsInvoiceId);
      return {
        id: row.id,
        workspaceId: row.workspaceId,
        kind: row.kind,
        status: row.status,
        number: row.number,
        subscriptionId: row.subscriptionId,
        periodFrom: row.periodFrom,
        periodTo: row.periodTo,
        termsDays: row.termsDays,
        issuedOn: row.issuedOn,
        dueOn: row.dueOn,
        paidOn: row.paidOn,
        paidReference: row.paidReference,
        vatVersionId: row.vatVersionId,
        vatTreatment: row.vatTreatment,
        vatRateBp: row.vatRateBp,
        subtotalMinor: row.subtotalMinor,
        vatMinor: row.vatMinor,
        totalMinor: total(row),
        // An invoice issued before a customer had a country (AIV-P5-074) was to a UAE one.
        issuedAs: row.issuedAs && {
          ...row.issuedAs,
          buyer: { ...row.issuedAs.buyer, countryKey: row.issuedAs.buyer.countryKey ?? VAT_COUNTRY },
        },
        sentAt: row.sentAt,
        remindedOn: row.remindedAt && gulfDay(row.remindedAt),
        requestKey: row.requestKey,
        version: row.updatedAt.toISOString(),
        lines: [],
        creditedQuantities: {},
        creditedVatMinor: notes.reduce((sum, note) => sum + note.vatMinor, 0),
        notes: notes.map((note) => ({ id: note.id, number: note.number ?? '', totalMinor: total(note) })),
        credits: credited ? { id: credited.id, number: credited.number ?? '' } : null,
      };
    });
  }

  return {
    tx,
    workspaceId,
    lock: () => lockInTransaction(tx, `billing.invoices:${workspaceId}`),
    subscriptions: workspaceSubscriptionStore(tx, audit, workspaceId),
    usage: usageStore(tx),
    async settings() {
      const [row] = await tx.select().from(financeSettings);
      if (!row) return null;
      const { id: _id, updatedAt: _at, ...settings } = row;
      return settings satisfies FinanceSettings;
    },
    async saveSettings(settings, at) {
      const values = { ...settings, updatedAt: at };
      await tx.insert(financeSettings).values(values).onConflictDoUpdate({ target: financeSettings.id, set: values });
    },
    async details() {
      const [row] = await tx.select().from(billingDetails).where(eq(billingDetails.workspaceId, workspaceId));
      if (!row) return null;
      const { workspaceId: _id, updatedAt: _at, ...details } = row;
      return details satisfies BillingDetails;
    },
    async saveDetails(details, at) {
      const values = { ...details, updatedAt: at };
      await tx
        .insert(billingDetails)
        .values({ workspaceId, ...values })
        .onConflictDoUpdate({ target: billingDetails.workspaceId, set: values });
    },
    list,
    async find(id) {
      const found = (await list()).find((row) => row.id === id);
      if (!found) return null;
      const lines = await tx
        .select()
        .from(invoiceLine)
        .where(and(eq(invoiceLine.workspaceId, workspaceId), eq(invoiceLine.invoiceId, id)))
        .orderBy(asc(invoiceLine.position));
      const taken = lines.length
        ? await tx
            .select({ lineId: invoiceLine.creditsLineId, quantity: sql<number>`sum(${invoiceLine.quantity})::int` })
            .from(invoiceLine)
            .where(
              and(
                eq(invoiceLine.workspaceId, workspaceId),
                inArray(
                  invoiceLine.creditsLineId,
                  lines.map((line) => line.id),
                ),
              ),
            )
            .groupBy(invoiceLine.creditsLineId)
        : [];
      // The billing details and finance's own are part of what is confirmed.
      const [mineAt] = await tx
        .select({ at: billingDetails.updatedAt })
        .from(billingDetails)
        .where(eq(billingDetails.workspaceId, workspaceId));
      const [ownAt] = await tx.select({ at: financeSettings.updatedAt }).from(financeSettings);
      const changes = [found.version, mineAt?.at.toISOString() ?? '', ownAt?.at.toISOString() ?? ''];
      return {
        ...found,
        version: changes.toSorted().at(-1) ?? found.version,
        lines: lines.map((line): StoredLine => ({
          id: line.id,
          kind: line.kind,
          name: line.name,
          included: line.included,
          quantity: line.quantity,
          unitMinor: line.unitMinor,
        })),
        creditedQuantities: Object.fromEntries(taken.map(({ lineId, quantity }) => [lineId, quantity])),
      };
    },
    async byRequestKey(requestKey) {
      const [row] = await tx
        .select({ id: invoice.id })
        .from(invoice)
        .where(and(mine, eq(invoice.requestKey, requestKey)));
      return row ?? null;
    },
    async forMonth(subscriptionId, month) {
      const [row] = await tx
        .select({ id: invoice.id, status: invoice.status })
        .from(invoice)
        .where(and(mine, eq(invoice.subscriptionId, subscriptionId), eq(invoice.subscriptionMonth, month)));
      return row ?? null;
    },
    async openManualDraft() {
      const open = (await list()).filter(
        (row) => row.kind === 'invoice' && row.status === 'draft' && !row.subscriptionId,
      );
      return (open.find((row) => row.number) ?? open[0])?.id ?? null;
    },
    async insert({ subscription, vat, totals, createdAt, ...row }) {
      const inserted = await tx
        .insert(invoice)
        .values({
          ...row,
          workspaceId,
          subscriptionId: subscription?.id ?? null,
          subscriptionMonth: subscription?.month ?? null,
          vatVersionId: vat.versionId,
          vatRateBp: vat.rateBp,
          subtotalMinor: totals.subtotalMinor,
          vatMinor: totals.vatMinor,
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing({ target: [invoice.subscriptionId, invoice.subscriptionMonth] })
        .returning({ id: invoice.id });
      return inserted.length === 1;
    },
    async insertLines(invoiceId, lines) {
      if (lines.length === 0) return;
      const [last] = await tx
        .select({ position: sql<number>`coalesce(max(${invoiceLine.position}), 0)::int` })
        .from(invoiceLine)
        .where(and(eq(invoiceLine.workspaceId, workspaceId), eq(invoiceLine.invoiceId, invoiceId)));
      await tx.insert(invoiceLine).values(
        lines.map(({ kind, name, included, quantity, unitMinor, creditsLineId }, i) => ({
          id: crypto.randomUUID(),
          workspaceId,
          invoiceId,
          position: (last?.position ?? 0) + i + 1,
          kind,
          name,
          included,
          quantity,
          unitMinor,
          creditsLineId: creditsLineId ?? null,
        })),
      );
    },
    async removeManualLines(invoiceId) {
      await tx
        .delete(invoiceLine)
        .where(
          and(
            eq(invoiceLine.workspaceId, workspaceId),
            eq(invoiceLine.invoiceId, invoiceId),
            eq(invoiceLine.kind, 'manual'),
          ),
        );
    },
    async update(id, { vat, totals, ...change }, at) {
      await tx
        .update(invoice)
        .set({
          ...change,
          ...(vat && { vatVersionId: vat.versionId, vatRateBp: vat.rateBp }),
          ...(totals && { subtotalMinor: totals.subtotalMinor, vatMinor: totals.vatMinor }),
          updatedAt: at,
        })
        .where(and(mine, eq(invoice.id, id)));
    },
    async pdf(id) {
      const [row] = await tx
        .select({ pdf: invoice.pdf })
        .from(invoice)
        .where(and(mine, eq(invoice.id, id)));
      return row?.pdf ?? null;
    },
    async nextNumber(series) {
      const [row] = await tx
        .insert(invoiceSeries)
        .values({ series, last: 1 })
        .onConflictDoUpdate({ target: invoiceSeries.series, set: { last: sql`${invoiceSeries.last} + 1` } })
        .returning({ last: invoiceSeries.last });
      if (!row) throw new Error('invoice series gave no number');
      return row.last;
    },
    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
