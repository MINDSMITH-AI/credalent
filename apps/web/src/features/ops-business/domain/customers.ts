// What the Customers page shows (AIV-P2-223, A-BizCust). Pure. Companies are named; no Plus member ever is.
import { LEAVE_REASONS, type LeaveReason, type PlusSales } from '@credalent/billing';
import type { Book, Company } from './book.ts';
import { customersIn, firstSale, plusPays, termsOf } from './figures.ts';
import { addMonths, closingDay, daysBetween, monthOf, monthsTo } from './months.ts';

/** How many months after the first the cohort table follows. */
export const COHORT_MONTHS = 5;
/** Start, then 1 to 5 months on: the share still paying, or null for a month that has not come. */
export type Cohort = { month: string; kept: (number | null)[] };

/** Customers by the first month they were paying at its end, as `customersIn` counts who joined. */
function cohorts<T>(rows: T[], paysOn: (row: T, day: string) => boolean, book: Book, first: string): Cohort[] {
  const now = monthOf(book.today);
  const months: string[] = [];
  for (let m = first; m <= now; m = addMonths(m, 1)) months.push(m);
  const paysIn = (row: T, month: string) => paysOn(row, closingDay(month, book.today));
  const started = new Map<string, T[]>();
  for (const row of rows) {
    const month = months.find((m) => paysIn(row, m));
    if (!month) continue;
    const group = started.get(month);
    if (group) group.push(row);
    else started.set(month, [row]);
  }
  return monthsTo(now, COHORT_MONTHS + 1).flatMap((month) => {
    const group = started.get(month);
    if (!group) return [];
    const kept = Array.from({ length: COHORT_MONTHS + 1 }, (_, after) => {
      const then = addMonths(month, after);
      return then > now ? null : Math.round((group.filter((row) => paysIn(row, then)).length / group.length) * 100);
    });
    return [{ month, kept }];
  });
}

/** Why Plus members left in the last three months; null when none did. `none`: they gave no reason. */
function leaving(plus: PlusSales[], today: string) {
  const from = `${addMonths(monthOf(today), -2)}-01`;
  const left = plus.filter((m) => m.endedOn !== null && m.endedOn >= from && m.endedOn <= today);
  if (left.length === 0) return null;
  const shares = [...LEAVE_REASONS, 'none' as const]
    .map((reason: LeaveReason | 'none') => ({
      reason,
      count: left.filter((m) => (m.leaveReason ?? 'none') === reason).length,
    }))
    .filter((share) => share.count > 0)
    .toSorted((a, b) => b.count - a.count)
    .map(({ reason, count }) => ({ reason, percent: Math.round((count / left.length) * 100) }));
  return shares;
}

/** Most urgent first. */
export const HEALTH = ['may_leave', 'watch', 'unknown', 'healthy'] as const;
export type Health = (typeof HEALTH)[number];
/** The rule the page states: days of the last 7 on which the company ran AI work. */
export const healthOf = (activeDays: number | null): Health =>
  activeDays === null ? 'unknown' : activeDays === 0 ? 'may_leave' : activeDays < 3 ? 'watch' : 'healthy';

/** Every company paying today or on a trial, most urgent first, then by what it pays. */
function companyRows(companies: Company[], today: string) {
  return companies
    .flatMap((company) => {
      const terms = termsOf(company, today);
      const netMinor = terms && terms.netMinor > 0 ? terms.netMinor : null;
      const trialDaysLeft =
        netMinor === null && company.trialEndsOn !== null && company.trialEndsOn >= today
          ? daysBetween(today, company.trialEndsOn)
          : null;
      if (netMinor === null && trialDaysLeft === null) return [];
      const { id, name, members, jobs, activeDays } = company;
      const plan = netMinor === null ? null : (terms?.planName ?? null);
      return [{ id, name, plan, netMinor, trialDaysLeft, members, jobs, activeDays, health: healthOf(activeDays) }];
    })
    .toSorted(
      (a, b) =>
        HEALTH.indexOf(a.health) - HEALTH.indexOf(b.health) ||
        (b.netMinor ?? 0) - (a.netMinor ?? 0) ||
        a.name.localeCompare(b.name),
    );
}
export type CompanyRow = ReturnType<typeof companyRows>[number];

export function customersView(book: Book) {
  const month = monthOf(book.today);
  const first = firstSale(book);
  const counted = first ? customersIn(book, month) : null;
  const before = first && first < month ? customersIn(book, addMonths(month, -1)) : null;
  return {
    month,
    totals: counted && {
      paying: counted.companies + counted.plus,
      /** Against the month before; null in the first month of sales. */
      change: before ? counted.companies + counted.plus - before.companies - before.plus : null,
      previousMonth: addMonths(month, -1),
      companies: { now: counted.companies, came: counted.joined.companies, left: counted.left.companies },
      plus: { now: counted.plus, came: counted.joined.plus, left: counted.left.plus },
    },
    cohorts: {
      companies: first ? cohorts(book.companies, (c, day) => (termsOf(c, day)?.netMinor ?? 0) > 0, book, first) : [],
      plus: first ? cohorts(book.plus, plusPays, book, first) : [],
    },
    leaving: leaving(book.plus, book.today),
    companies: companyRows(book.companies, book.today),
  };
}
export type CustomersView = ReturnType<typeof customersView>;
