import { orderBasis } from './order.ts';
import type { CandidateRow } from './ranking.ts';
import { topPick } from './simple.ts';

// The one candidate review table (ranking redesign, 15 Dec 2026): its summary headline and its pages. Pure.

/**
 * What the summary's headline says, from the real state: nobody assessed; nobody backed (every backed score is 0, so
 * the order rests on claims that count zero, AGENTS.md 1.6); one candidate strictly ahead on backed evidence; or a tie
 * at the top. A larger claim never reads as a lead.
 */
export type Headline = 'none' | 'claimsOnly' | 'lead' | 'tied';

export function headline(rows: readonly CandidateRow[]): Headline {
  const basis = orderBasis(rows);
  if (basis === 'none') return 'none';
  if (basis === 'claims') return 'claimsOnly';
  // SAFETY: "lead" only for a top pick, strictly ahead on the backed score; a tie names nobody.
  return topPick(rows) ? 'lead' : 'tied';
}

/** Rows per page of the review table: six, as the approved reference draws it ("1–6 of 22 · 1 / 4"). */
export const PAGE_SIZE = 6;

/** How many pages `count` rows take; at least one, so an empty result still reads "page 1 of 1". */
export const pageCount = (count: number) => Math.max(1, Math.ceil(count / PAGE_SIZE));

/** The rows of page `page` (from 0), clamped to the last page, so a narrower filter never shows an empty page. */
export function pageOf<T>(rows: readonly T[], page: number): { rows: T[]; page: number; from: number } {
  const last = pageCount(rows.length) - 1;
  const at = Math.min(Math.max(0, page), last);
  return { rows: rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE), page: at, from: at * PAGE_SIZE };
}
