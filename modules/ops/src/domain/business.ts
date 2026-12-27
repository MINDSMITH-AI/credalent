// What an Owner records about the business (AIV-P2-222, ADR-031): a month's costs, cash and goals, and how many people
// visited. Pure. Money is integer minor units in AED (AGENTS.md 3.8). Assessment and ranking never read it (1.8).
import { z } from 'zod';

/** Where a visit or a customer came from, in the artboard's words. */
export const SOURCES = ['recruiter_share', 'search', 'linkedin', 'customer', 'partner', 'other'] as const;
export type Source = (typeof SOURCES)[number];
export const AUDIENCES = ['company', 'candidate'] as const;
export type Audience = (typeof AUDIENCES)[number];
/** The six costs of the "All costs" table, in its order. The first three are the direct costs. */
export const COST_KEYS = ['aiCloud', 'cardFees', 'support', 'product', 'marketing', 'office'] as const;
export type CostKey = (typeof COST_KEYS)[number];
export const DIRECT_COSTS: readonly CostKey[] = ['aiCloud', 'cardFees', 'support'];

export const MIN_REASON_LENGTH = 10;
// AED 100,000,000 in fils: a bound a typo cannot pass, not a rule about the business.
const amount = z.int().min(0).max(10_000_000_000);
const signed = z.int().min(-10_000_000_000).max(10_000_000_000);
const count = z.int().min(0).max(100_000);

/** A calendar month in Gulf time, `YYYY-MM`. */
export const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const costs = z.strictObject({
  aiCloud: amount,
  cardFees: amount,
  support: amount,
  product: amount,
  marketing: amount,
  office: amount,
} satisfies Record<CostKey, typeof amount>);
const goals = z.strictObject({ salesMinor: amount, profitMinor: signed, newCompanies: count, lostCompanies: count });

/** What the form saves. A part left out is null, so its figures read "Not yet available", never 0 (AGENTS.md 1.7). */
export const monthFieldsSchema = z.strictObject({
  costs: costs.nullable(),
  bankMinor: signed.nullable(),
  /** Marketing money by where it was spent; part of the marketing cost, never added to it. */
  spend: z.partialRecord(z.enum(SOURCES), amount).nullable(),
  goals: goals.nullable(),
});
export type MonthFields = z.infer<typeof monthFieldsSchema>;
/** `example` marks the seed's invented rows, so the pages can say so and leave them out. */
export type BusinessMonth = MonthFields & { month: string; example: boolean };

export type VisitCount = {
  month: string;
  audience: Audience;
  source: Source;
  example: boolean;
  visits: number;
  signUps: number;
};
export type VisitKey = { day: string; audience: Audience; source: Source };

export type BusinessErrorCode = 'reason_required' | 'invalid' | 'month_ahead';
export class BusinessError extends Error {
  readonly code: BusinessErrorCode;
  constructor(code: BusinessErrorCode) {
    super(code);
    this.name = 'BusinessError';
    this.code = code;
  }
}
