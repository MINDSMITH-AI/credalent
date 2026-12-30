// The Transactions page's address and filters (AIV-P2-246): what the browser needs, so no module values. Pure (ADR-003).
import { z } from 'zod';

export const TRANSACTIONS_PAGE = '/ops/billing/transactions';
export const TRANSACTION_TYPES = ['invoice', 'credit_note', 'payment'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

// A missing or malformed parameter falls back to the default, never an error. Opaque ids and days only (AGENTS.md 1.2).
const param = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
const filtersSchema = z.object({
  from: param(z.iso.date()),
  to: param(z.iso.date()),
  type: param(z.enum(TRANSACTION_TYPES)),
  company: param(z.uuid()),
  page: param(z.coerce.number().int().min(1)),
});

export type TransactionFilters = { from: string; to: string; type?: TransactionType; company?: string };

/** The filters in the URL; with none, the whole Gulf month `today` is in. */
export function transactionFilters(raw: Record<string, unknown>, today: string): TransactionFilters & { page: number } {
  const { from, to, type, company, page } = filtersSchema.parse(raw);
  const [year = 0, month = 0] = today.split('-').map(Number);
  return {
    from: from ?? `${today.slice(0, 7)}-01`,
    to: to ?? new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    ...(type && { type }),
    ...(company && { company }),
    page: page ?? 1,
  };
}

export const transactionsHref = ({ from, to, type, company }: TransactionFilters, page: number) =>
  `${TRANSACTIONS_PAGE}?${new URLSearchParams({
    from,
    to,
    ...(type && { type }),
    ...(company && { company }),
    page: String(page),
  })}`;
