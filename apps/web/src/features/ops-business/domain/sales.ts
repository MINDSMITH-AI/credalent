// The Sales page's figures (AIV-P2-223), and the "what people buy" rows My business shows too. Pure.
import type { Source } from '@credalent/ops';
import type { Book, Company } from './book.ts';
import { customersIn, history, plusPays, termsOf, type Movement } from './figures.ts';
import { addMonths, closingDay, monthOf } from './months.ts';

/** "163.9k": a chart's short figure in AED, from fils. */
export const short = (minor: number) =>
  new Intl.NumberFormat('en-AE', { notation: 'compact', maximumFractionDigits: 1 })
    .format(minor / 100)
    .replace(/K$/, 'k');

/** `value` against `before`, in whole percent; null when there is nothing to compare with. */
export const percentChange = (value: number, before: number | undefined) =>
  before ? Math.round(((value - before) / before) * 100) : null;

export type BuyRow = {
  key: string;
  kind: 'plan' | 'plus' | 'extras';
  /** The plan's own name; empty for Plus and extras, which the page words. */
  name: string;
  /** Companies on the plan, Plus members, or companies paying for extras. */
  count: number;
  /** `count` less what it was at the end of the month before. */
  change: number;
  minor: number;
  percent: number;
};

/** What is paid for on `day`: each plan, Plus, and the extras (what a company pays above its plan). */
function boughtOn(book: Book, day: string) {
  const rows = new Map<string, Pick<BuyRow, 'kind' | 'name' | 'count' | 'minor'>>();
  const add = (key: string, kind: BuyRow['kind'], name: string, minor: number) => {
    const row = rows.get(key) ?? { kind, name, count: 0, minor: 0 };
    rows.set(key, { ...row, count: row.count + 1, minor: row.minor + minor });
  };
  for (const company of book.companies) {
    const terms = termsOf(company, day);
    if (!terms || terms.netMinor <= 0) continue;
    add(`plan:${terms.planName}`, 'plan', terms.planName, terms.planMinor);
    const extras = terms.netMinor - terms.planMinor;
    if (extras > 0) add('extras', 'extras', '', extras);
  }
  for (const member of book.plus) if (plusPays(member, day)) add('plus', 'plus', '', member.netMinor);
  return rows;
}

/** The rows of "What people buy" for the running month, largest first, extras last. They add up to the month's sales. */
export function buys(book: Book): BuyRow[] {
  const month = monthOf(book.today);
  const now = boughtOn(book, book.today);
  const before = boughtOn(book, closingDay(addMonths(month, -1), book.today));
  const total = [...now.values()].reduce((sum, row) => sum + row.minor, 0);
  return [...new Set([...now.keys(), ...before.keys()])]
    .map((key) => {
      const row = now.get(key) ?? {
        ...(before.get(key) as NonNullable<ReturnType<typeof now.get>>),
        count: 0,
        minor: 0,
      };
      return {
        key,
        ...row,
        change: row.count - (before.get(key)?.count ?? 0),
        percent: total > 0 ? Math.round((row.minor / total) * 100) : 0,
      };
    })
    .toSorted((a, b) => Number(a.kind === 'extras') - Number(b.kind === 'extras') || b.minor - a.minor);
}

export type SourceRow = { source: Source | 'unknown'; minor: number };

const paid = (company: Company, day: string) => termsOf(company, day)?.netMinor ?? 0;

/** This month's new company sales by where the company came from; Plus members have no stored source. */
function newBySource(book: Book): SourceRow[] {
  const eve = closingDay(addMonths(monthOf(book.today), -1), book.today);
  const by = new Map<Source | 'unknown', number>();
  for (const company of book.companies) {
    const now = paid(company, book.today);
    if (now <= 0 || paid(company, eve) > 0) continue;
    const source = company.source ?? 'unknown';
    by.set(source, (by.get(source) ?? 0) + now);
  }
  return [...by].map(([source, minor]) => ({ source, minor })).toSorted((a, b) => b.minor - a.minor);
}

export function salesView(book: Book) {
  const month = monthOf(book.today);
  const months = history(book);
  const current: Movement | undefined = months.at(-1);
  const paying = book.companies.flatMap((company) => {
    const minor = termsOf(company, book.today)?.netMinor ?? 0;
    return minor > 0 ? [minor] : [];
  });
  const joined = customersIn(book, month).joined;
  const lastSix = months.slice(-6).toReversed();
  const flows = lastSix.map((m) => ({ month: m.month, came: m.added + m.more, went: m.less + m.left }));
  const came = flows.reduce((sum, f) => sum + f.came, 0);
  const lost = -flows.reduce((sum, f) => sum + f.went, 0);
  const sources = newBySource(book);
  return {
    month,
    /** Oldest first, from the first sale on; empty when nobody ever paid. */
    months,
    sales: current?.close ?? null,
    changePercent: current ? percentChange(current.close, months.at(-2)?.close) : null,
    yearly: current ? current.close * 12 : null,
    /** To the whole dirham. */
    average: paying.length ? Math.round(paying.reduce((a, b) => a + b, 0) / paying.length / 100) * 100 : null,
    newSales: current ? { minor: current.added, ...joined } : null,
    flows,
    /** Dirhams in for each one lost over the months of `flows`; null when nothing was lost. */
    cameForEachLost: lost > 0 ? came / lost : null,
    buys: current ? buys(book) : null,
    sources: current ? { total: sources.reduce((sum, s) => sum + s.minor, 0), rows: sources } : null,
  };
}
export type SalesView = ReturnType<typeof salesView>;
