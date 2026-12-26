// The figures the business pages share, worked out from the records (AIV-P2-222). Pure; money is integer minor units in
// AED, before VAT.
import type { PlusSales, SalesStep } from '@credalent/billing';
import type { Book, Company } from './book.ts';
import { addMonths, closingDay, monthOf, monthsTo } from './months.ts';

/** What a company pays on `day`; null when it pays nothing: no subscription, not begun, or ended. */
export function termsOf(company: Company, day: string): SalesStep | null {
  const { sales } = company;
  if (!sales || sales.startsOn > day || (sales.endsOn !== null && sales.endsOn <= day)) return null;
  return sales.steps.findLast((step) => step.from <= day) ?? null;
}
export const plusPays = (member: PlusSales, day: string) =>
  member.startedOn <= day && (member.endedOn === null || member.endedOn > day);

/** What each paying customer pays on `day`, by id: companies and Plus members together. */
export function payingOn(book: Book, day: string): Map<string, number> {
  const paying = new Map<string, number>();
  for (const company of book.companies) {
    const terms = termsOf(company, day);
    // A price of 0 is not a paying customer.
    if (terms && terms.netMinor > 0) paying.set(company.id, terms.netMinor);
  }
  for (const member of book.plus) if (plusPays(member, day)) paying.set(member.id, member.netMinor);
  return paying;
}
const sum = (values: Iterable<number>) => [...values].reduce((total, n) => total + n, 0);

export type Movement = {
  month: string;
  open: number;
  /** Customers who did not pay at the end of the month before. */
  added: number;
  more: number;
  /** `less` and `left` are amounts lost, 0 or below. */
  less: number;
  left: number;
  close: number;
};

/** Why sales changed in a month. `open + added + more + less + left` is always `close`. */
export function movement(book: Book, month: string): Movement {
  const before = payingOn(book, closingDay(addMonths(month, -1), book.today));
  const after = payingOn(book, closingDay(month, book.today));
  const found = { month, open: sum(before.values()), added: 0, more: 0, less: 0, left: 0, close: sum(after.values()) };
  for (const [id, now] of after) {
    const was = before.get(id);
    if (was === undefined) found.added += now;
    else if (now > was) found.more += now - was;
    else found.less += now - was;
  }
  for (const [id, was] of before) if (!after.has(id)) found.left -= was;
  return found;
}

/** Of last month's sales, the part the same customers still pay, in percent; null when nobody paid last month. */
export const keptPercent = ({ open, more, less, left }: Movement) =>
  open > 0 ? Math.round(((open + more + less + left) / open) * 100) : null;

/** The first month anyone paid; null when nobody ever has, and every sales figure is then "Not yet available". */
export function firstSale(book: Book): string | null {
  const days = [
    ...book.companies.flatMap(({ sales }) => (sales?.steps.some((s) => s.netMinor > 0) ? [sales.startsOn] : [])),
    ...book.plus.map((member) => member.startedOn),
  ].filter((day) => day <= book.today);
  return days.length > 0 ? monthOf(days.toSorted()[0] as string) : null;
}

/** The last `count` months' movements, oldest first, from the first sale on; empty when nobody ever paid. */
export function history(book: Book, count = 12): Movement[] {
  const first = firstSale(book);
  if (!first) return [];
  return monthsTo(monthOf(book.today), count)
    .filter((month) => month >= first)
    .map((month) => movement(book, month));
}

type Counts = { companies: number; plus: number };
export type Counted = Counts & { month: string; joined: Counts; left: Counts };

const companyPays = (on: string) => (c: Company) => (termsOf(c, on)?.netMinor ?? 0) > 0;
const memberPays = (on: string) => (m: PlusSales) => plusPays(m, on);
const tally = <T>(rows: T[], is: (row: T) => boolean, not?: (row: T) => boolean) =>
  rows.filter((row) => is(row) && !not?.(row)).length;

/** Paying customers at the month's end, and who came and left in it. */
export function customersIn(book: Book, month: string): Counted {
  const day = closingDay(month, book.today);
  const eve = closingDay(addMonths(month, -1), book.today);
  return {
    month,
    companies: tally(book.companies, companyPays(day)),
    plus: tally(book.plus, memberPays(day)),
    joined: {
      companies: tally(book.companies, companyPays(day), companyPays(eve)),
      plus: tally(book.plus, memberPays(day), memberPays(eve)),
    },
    left: {
      companies: tally(book.companies, companyPays(eve), companyPays(day)),
      plus: tally(book.plus, memberPays(eve), memberPays(day)),
    },
  };
}

/** A month's costs added up; null when none were entered. */
export const costsOf = (book: Book, month: string): number | null => {
  const costs = book.months.find((m) => m.month === month)?.costs;
  return costs ? sum(Object.values(costs)) : null;
};
/** Sales less costs; null when the month has no costs, never sales alone, and before the first sale. */
export const profitOf = (book: Book, month: string): number | null => {
  const costs = costsOf(book, month);
  const first = firstSale(book);
  return costs === null || first === null || month < first
    ? null
    : sum(payingOn(book, closingDay(month, book.today)).values()) - costs;
};
