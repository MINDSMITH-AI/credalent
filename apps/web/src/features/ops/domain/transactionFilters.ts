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

/** The first or last day of the month `day` is in. */
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const monthEnd = (day: string) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * The filters in the URL. A missing end is that of the other end's month, or with neither of the month `today` is in,
 * and ends given the wrong way round are swapped: a reversed range would read as an empty period.
 */
export function transactionFilters(raw: Record<string, unknown>, today: string): TransactionFilters & { page: number } {
  const { from, to, type, company, page } = filtersSchema.parse(raw);
  const start = from ?? monthStart(to ?? today);
  const end = to ?? monthEnd(from ?? today);
  return {
    from: start <= end ? start : end,
    to: start <= end ? end : start,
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
