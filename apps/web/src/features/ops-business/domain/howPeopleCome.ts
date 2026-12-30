// How people come (AIV-P2-224, A-BizFunnel): this month's two paths, where visitors come from, and the trials. Pure.
// A figure with no record is null, which reads "Not yet available", never 0.
import type { Source } from '@credalent/ops';
import type { Book, Company } from './book.ts';
import { firstSale, payingOn, termsOf } from './figures.ts';
import { addMonths, closingDay, daysBetween, monthOf } from './months.ts';

export type Step = {
  id: 'visited' | 'trial' | 'used' | 'pays' | 'account' | 'applied' | 'sawPlus' | 'joined';
  people: number | null;
  /**
   * How many of 100 of the step before; null on the first step, when either count is unknown or the first is 0, and
   * when more are at this step than at the one before (a trial an operator made had no visit): that is no share.
   */
  of100: number | null;
};

const steps = (rows: [Step['id'], number | null][]): Step[] =>
  rows.map(([id, people], i) => {
    const before = i > 0 ? (rows[i - 1]?.[1] ?? null) : null;
    return { id, people, of100: people === null || !before || people > before ? null : (people / before) * 100 };
  });

/** The artboard's rows; "Partners and others" is two source words. */
export const SOURCE_ROWS = [
  ['recruiter_share', ['recruiter_share']],
  ['search', ['search']],
  ['linkedin', ['linkedin']],
  ['customer', ['customer']],
  ['partners', ['partner', 'other']],
] as const satisfies readonly (readonly [string, readonly Source[]])[];
export type SourceRow = (typeof SOURCE_ROWS)[number][0];

const total = (values: number[]) => values.reduce((sum, n) => sum + n, 0);

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] as number;
  return sorted.length % 2 ? high : Math.round(((sorted[middle - 1] as number) + high) / 2);
};

export function howPeopleComeView(book: Book) {
  const { today, pilot } = book;
  const month = monthOf(today);
  const sold = !pilot && firstSale(book) !== null;
  const visits = book.visits.filter((row) => row.month === month);
  const counted = (audience: 'company' | 'candidate', what: 'visits' | 'signUps') => {
    const rows = visits.filter((row) => row.audience === audience);
    return rows.length ? total(rows.map((row) => row[what])) : null;
  };

  const joined = book.companies.filter((c) => monthOf(c.joinedOn) === month);
  // Use is only known for the last 7 days, so week one is known only for companies still in it.
  const inWeekOne = joined.every((c) => c.activeDays !== null && daysBetween(c.joinedOn, today) < 7);
  const companies = steps([
    ['visited', counted('company', 'visits')],
    ['trial', book.companies.length ? joined.length : null],
    ['used', book.companies.length && inWeekOne ? joined.filter((c) => (c.activeDays ?? 0) > 0).length : null],
    ['pays', sold ? joined.filter((c) => (termsOf(c, today)?.netMinor ?? 0) > 0).length : null],
  ]);
  const candidates = steps([
    ['visited', counted('candidate', 'visits')],
    ['account', counted('candidate', 'signUps')],
    // No record the console may read.
    ['applied', null],
    ['sawPlus', null],
    [
      'joined',
      !pilot && book.plus.length
        ? book.plus.filter((m) => monthOf(m.startedOn) === month && m.startedOn <= today).length
        : null,
    ],
  ]);

  // Companies that pay now and did not at the end of last month.
  const paid = payingOn(book, closingDay(addMonths(month, -1), today));
  const paying = payingOn(book, today);
  const newCompanies: Company[] = sold ? book.companies.filter((c) => paying.has(c.id) && !paid.has(c.id)) : [];
  // One new company from nowhere known could belong to any source, so no source has a price until all are recorded.
  const unknown = newCompanies.filter((c) => c.source === null).length;
  const spend = book.money && !pilot ? (book.months.find((m) => m.month === month)?.spend ?? null) : null;
  const rows = SOURCE_ROWS.map(([id, words]) => {
    const is = (source: Source | null) => (words as readonly (Source | null)[]).includes(source);
    const from = visits.filter((row) => is(row.source));
    const customers = sold ? newCompanies.filter((c) => is(c.source)).length : null;
    const spent = words.flatMap((word) => spend?.[word] ?? []);
    const spentMinor = spent.length ? total(spent) : null;
    return {
      id,
      visits: total(from.map((row) => row.visits)),
      customers,
      spentMinor,
      perCustomerMinor: spentMinor !== null && customers && !unknown ? Math.round(spentMinor / customers) : null,
    };
  });
  const priced = rows.filter((row) => row.perCustomerMinor !== null);
  const dearest =
    priced.length > 1
      ? priced.toSorted((a, b) => (b.perCustomerMinor as number) - (a.perCustomerMinor as number))[0]
      : undefined;

  const trials = book.companies.filter((c) => c.active && c.trialEndsOn !== null && c.trialEndsOn >= book.trialToday);
  const daysToPay = pilot
    ? []
    : book.companies.flatMap((c) => {
        const first = c.sales?.steps.find((step) => step.netMinor > 0);
        return first && first.from <= today && first.from >= c.joinedOn ? [daysBetween(c.joinedOn, first.from)] : [];
      });

  return {
    month,
    pilot,
    companies,
    candidates,
    sources: {
      rows,
      showVisits: visits.length > 0,
      showCustomers: sold,
      showSpend: spend !== null,
      spentMinor: spend ? total(Object.values(spend)) : null,
      /** New paying companies with no source recorded: in no row. */
      unknown,
      dearest: dearest?.id ?? null,
      /** Whether spend is hidden from this reader rather than missing. */
      money: book.money && !pilot,
    },
    trials: book.companies.length
      ? {
          running: trials.length,
          nextEndsOn: trials.map((c) => c.trialEndsOn as string).toSorted()[0] ?? null,
          needHelp: trials.filter((c) => c.jobs === 0).length,
        }
      : null,
    daysToPay: median(daysToPay),
  };
}
export type HowPeopleComeView = ReturnType<typeof howPeopleComeView>;
