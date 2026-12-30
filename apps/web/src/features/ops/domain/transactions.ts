// The console's Transactions page (AIV-P2-246): money events read from invoices. Pure: no React, no I/O (ADR-003).
import { paidMinor } from '@credalent/billing';
import type { InvoiceListRow } from './invoices.ts';
import { PAGE_SIZE } from './masterData.ts';
import { TRANSACTION_TYPES, type TransactionFilters, type TransactionType } from './transactionFilters.ts';

export type Transaction = {
  type: TransactionType;
  /** A Gulf day: the day issued, or for a payment the day paid. */
  day: string;
  /** Negative on a credit note. */
  amountMinor: number;
  /** The invoice or credit note its record page shows; a payment's is the invoice it paid. */
  row: InvoiceListRow;
};

/** What happened to each invoice and credit note. A draft, an undone send among them, is not a money event. */
export function transactionsOf(rows: readonly InvoiceListRow[]): Transaction[] {
  const notes = Map.groupBy(
    rows.filter((row) => row.kind === 'credit_note' && row.status !== 'draft'),
    (note) => note.credits?.id,
  );
  return rows.flatMap((row): Transaction[] => {
    if (row.status === 'draft' || !row.issuedOn) return [];
    if (row.kind === 'credit_note')
      return [{ type: 'credit_note', day: row.issuedOn, amountMinor: 0 - row.totalMinor, row }];
    const issued: Transaction = { type: 'invoice', day: row.issuedOn, amountMinor: row.totalMinor, row };
    if (row.status !== 'paid' || !row.paidOn) return [issued];
    const amountMinor = paidMinor(row.totalMinor, row.paidOn, notes.get(row.id) ?? []);
    return [issued, { type: 'payment', day: row.paidOn, amountMinor, row }];
  });
}

export type TransactionTotals = { invoicedMinor: number; creditedMinor: number; paidMinor: number };

// Newest first; within a day the later step of an invoice's life first, then the number, so the order never moves.
const newestFirst = (a: Transaction, b: Transaction) =>
  b.day.localeCompare(a.day) ||
  TRANSACTION_TYPES.indexOf(b.type) - TRANSACTION_TYPES.indexOf(a.type) ||
  (b.row.number ?? '').localeCompare(a.row.number ?? '') ||
  a.row.id.localeCompare(b.row.id);

/**
 * One page of the period's transactions, and its totals. The totals follow the dates and the company, not the type, so
 * "Paid" does not drop to zero on a list of invoices. Null when the period has nothing: no figure, never 0.
 * shortcut: every invoice is read and worked through on each view; page in the database past a few thousand.
 */
export function transactionsView(rows: readonly InvoiceListRow[], filters: TransactionFilters & { page: number }) {
  const { from, to, type, company } = filters;
  const period = transactionsOf(rows).filter(
    (one) => one.day >= from && one.day <= to && (!company || one.row.workspaceId === company),
  );
  const sum = (of: TransactionType) => period.reduce((n, one) => (one.type === of ? n + one.amountMinor : n), 0);
  const totals: TransactionTotals | null =
    period.length === 0
      ? null
      : { invoicedMinor: sum('invoice'), creditedMinor: Math.abs(sum('credit_note')), paidMinor: sum('payment') };
  const matching = period.filter((one) => !type || one.type === type).toSorted(newestFirst);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(pages, filters.page);
  return {
    totals,
    rows: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    page,
    pages,
    total: matching.length,
  };
}
