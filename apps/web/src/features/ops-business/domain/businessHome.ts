// My business (AIV-P2-223): the month and the last 12 months in one look. Pure; every rule the page states is here.
import { gulfMonth } from '@credalent/ops';
import type { Book, Company } from './book.ts';
import { costsOf, customersIn, history, keptPercent, profitOf, termsOf } from './figures.ts';
import { addMonths, daysBetween, monthOf, monthsTo } from './months.ts';
import { buys, percentChange } from './sales.ts';

/** How soon a trial ends to be worth a call, and how many companies the page names. */
export const TRIAL_DAYS = 7;
export const TALK_TO = 4;
/** The page's own switch over its five figures. */
export type Period = 'month' | 'year';

/** Share of the ratings given in `months` that are fine or great; null when nobody rated. */
function happy(book: Book, months: string[]) {
  const rated = book.requests.filter((r) => r.rating && r.ratedAt && months.includes(gulfMonth(r.ratedAt)));
  return rated.length
    ? {
        percent: Math.round((rated.filter((r) => r.rating !== 'poor').length / rated.length) * 100),
        rated: rated.length,
      }
    : null;
}

function talkTo(book: Book) {
  const active = book.companies.filter((company) => company.active);
  const netOf = (company: Company) => termsOf(company, book.today)?.netMinor ?? 0;
  const endsSoon = (company: Company) =>
    company.trialEndsOn !== null &&
    company.trialEndsOn >= book.trialToday &&
    daysBetween(book.trialToday, company.trialEndsOn) <= TRIAL_DAYS;
  const trials = active
    .filter(endsSoon)
    .toSorted((a, b) => (a.trialEndsOn as string).localeCompare(b.trialEndsOn as string));
  const quiet = active
    .filter((company) => !endsSoon(company) && netOf(company) > 0 && company.activeDays === 0)
    .toSorted((a, b) => netOf(b) - netOf(a));
  return [...trials, ...quiet].slice(0, TALK_TO).map((company) => ({
    id: company.id,
    name: company.name,
    reason: endsSoon(company) ? ('trial' as const) : ('quiet' as const),
    trialEndsOn: company.trialEndsOn,
    activeDays: company.activeDays,
    minor: netOf(company),
  }));
}

const goal = (key: 'sales' | 'newCompanies' | 'profit' | 'lost', actual: number | null, target: number) => {
  // Companies lost is a ceiling; the others are floors.
  const gap = actual === null ? null : key === 'lost' ? actual - target : target - actual;
  return { key, actual, target, gap: gap === null ? null : Math.max(0, gap) };
};

export function businessHomeView(book: Book) {
  const month = monthOf(book.today);
  const before = addMonths(month, -1);
  const months = history(book);
  const current = months.at(-1) ?? null;
  const previous = months.at(-2);
  const first = months[0];

  const profit = book.money ? profitOf(book, month) : null;
  const profitBefore = book.money ? profitOf(book, before) : null;
  const profits = book.money
    ? months.flatMap((m) => {
        const value = profitOf(book, m.month);
        return value === null ? [] : [value];
      })
    : [];

  const counted = current ? customersIn(book, month) : null;
  const paying = (at: string) => {
    const then = customersIn(book, at);
    return then.companies + then.plus;
  };
  const kept = months.flatMap((m) => {
    const percent = keptPercent(m);
    return percent === null ? [] : [percent];
  });
  const happyNow = happy(book, [month]);
  const happyBefore = happy(book, [before]);

  const goals = book.months.find((m) => m.month === month)?.goals ?? null;

  const companyVisits = book.visits.filter((v) => v.month === month && v.audience === 'company');
  const signedUp = book.companies.filter((c) => monthOf(c.joinedOn) === month);
  const nowPaying = signedUp.filter((c) => (termsOf(c, book.today)?.netMinor ?? 0) > 0).length;

  const supportCost = book.money ? (book.months.find((m) => m.month === month)?.costs?.support ?? null) : null;
  const asked = book.requests.filter((r) => gulfMonth(r.createdAt) === month).length;
  const answered = book.requests.filter((r) => r.firstAnsweredAt && gulfMonth(r.firstAnsweredAt) === month);

  return {
    month,
    previousMonth: before,
    money: book.money,
    /** How many months of sales there are, at most 12, and the first of them. */
    monthCount: months.length,
    firstMonth: first?.month ?? null,
    kpis: {
      month: {
        sales: current && {
          value: current.close,
          diff: previous ? current.close - previous.close : null,
          percent: percentChange(current.close, previous?.close),
        },
        profit: profit === null ? null : { value: profit, diff: profitBefore === null ? null : profit - profitBefore },
        customers: counted && {
          value: counted.companies + counted.plus,
          companies: counted.companies,
          plus: counted.plus,
          diff: previous ? counted.companies + counted.plus - paying(before) : null,
        },
        kept:
          current && keptPercent(current) !== null
            ? {
                value: keptPercent(current) as number,
                diff:
                  previous && keptPercent(previous) !== null
                    ? (keptPercent(current) as number) - (keptPercent(previous) as number)
                    : null,
              }
            : null,
        happy: happyNow && { ...happyNow, diff: happyBefore ? happyNow.percent - happyBefore.percent : null },
      },
      year: {
        sales: current && { value: months.reduce((sum, m) => sum + m.close, 0) },
        profit: profits.length ? { value: profits.reduce((a, b) => a + b, 0), months: profits.length } : null,
        customers: counted &&
          first && {
            value: counted.companies + counted.plus,
            diff: counted.companies + counted.plus - paying(first.month),
          },
        kept: kept.length
          ? { value: Math.round(kept.reduce((a, b) => a + b, 0) / kept.length), months: kept.length }
          : null,
        happy: happy(book, monthsTo(month, 12)),
      },
    },
    /** The sales and costs chart; `costs` is null for a role that may not see them. */
    chart: {
      months: months.map((m) => m.month),
      sales: months.map((m) => m.close),
      costs: book.money ? months.map((m) => costsOf(book, m.month)) : null,
    },
    movement: current,
    goals: goals && [
      goal('sales', current?.close ?? null, goals.salesMinor),
      goal('newCompanies', counted?.joined.companies ?? null, goals.newCompanies),
      ...(book.money && goals.profitMinor !== null ? [goal('profit', profit, goals.profitMinor)] : []),
      goal('lost', counted?.left.companies ?? null, goals.lostCompanies),
    ],
    talk: book.companies.length ? talkTo(book) : null,
    buys: current ? buys(book) : null,
    funnel: {
      visits: companyVisits.length ? companyVisits.reduce((sum, v) => sum + v.visits, 0) : null,
      signedUp: book.companies.length ? signedUp.length : null,
      paying: nowPaying,
      percent: signedUp.length ? Math.round((nowPaying / signedUp.length) * 100) : null,
      plusJoined: book.plus.length ? book.plus.filter((m) => monthOf(m.startedOn) === month).length : null,
    },
    support: {
      open: book.requests.length ? book.requests.filter((r) => r.closedAt === null).length : null,
      onTimePercent: answered.length
        ? Math.round((answered.filter((r) => (r.firstAnsweredAt as Date) <= r.dueAt).length / answered.length) * 100)
        : null,
      costEach: supportCost !== null && asked > 0 ? Math.round(supportCost / asked) : null,
    },
  };
}
export type BusinessHomeView = ReturnType<typeof businessHomeView>;
