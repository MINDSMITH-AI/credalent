// What if (AIV-P2-224, A-BizWhatIf): the artboard's own 12-month sum, started from the real book. Pure; every result is
// a projection and nothing is saved by it. A figure with no record is null, never 0.
import { z } from 'zod';
import type { Book } from './book.ts';
import { costsOf, customersIn, history, payingOn, plusPays, termsOf } from './figures.ts';
import { addMonths, monthOf, monthsTo } from './months.ts';

export const LINES = ['nw', 'np', 'lw', 'lp', 'pr', 'cg'] as const;
export type Line = (typeof LINES)[number];
export type Lines = Record<Line, number>;
export type Range = { min: number; max: number; step: number };

/** The paying customers of one kind today and what one pays on average; null when nobody of that kind pays. */
type Paying = { count: number; averageMinor: number } | null;
const paying = (amounts: number[]): Paying =>
  amounts.length ? { count: amounts.length, averageMinor: amounts.reduce((a, b) => a + b, 0) / amounts.length } : null;

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const toStep = (value: number, step: number) => Math.round(value / step) * step;

/**
 * Where the lines start: the average of the last three finished months with sales (this month when none has finished).
 * Price and cost growth start at no change.
 */
function startingLines(book: Book): Lines {
  const current = monthOf(book.today);
  const months = history(book).map((m) => m.month);
  const finished = months.filter((month) => month < current).slice(-3);
  const counted = (finished.length ? finished : months.slice(-1)).map((month) => customersIn(book, month));
  const left = (kind: 'companies' | 'plus') =>
    counted.flatMap((m) => {
      const before = m[kind] - m.joined[kind] + m.left[kind];
      return before > 0 ? [(m.left[kind] / before) * 100] : [];
    });
  return {
    nw: Math.round(average(counted.map((m) => m.joined.companies))),
    np: Math.round(average(counted.map((m) => m.joined.plus))),
    lw: toStep(average(left('companies')), 0.5),
    lp: toStep(average(left('plus')), 0.5),
    pr: 0,
    cg: 0,
  };
}

export function whatIfView(book: Book) {
  const month = monthOf(book.today);
  const companies = paying(
    book.companies.flatMap((c) => {
      const net = termsOf(c, book.today)?.netMinor ?? 0;
      return net > 0 ? [net] : [];
    }),
  );
  const plus = paying(book.plus.filter((m) => plusPays(m, book.today)).map((m) => m.netMinor));
  // The latest month, up to this one, that has the figure typed.
  const latest = <T>(of: (month: string) => T | null) =>
    monthsTo(month, 12)
      .toReversed()
      .flatMap((m) => {
        const value = of(m);
        return value === null ? [] : [{ month: m, value }];
      })[0] ?? null;
  const costs = latest((m) => costsOf(book, m));
  const bank = latest((m) => book.months.find((row) => row.month === m)?.bankMinor ?? null);
  const defaults = startingLines(book);
  const ranges: Record<Line, Range> = {
    nw: { min: 0, max: Math.max(12, defaults.nw * 2), step: 1 },
    np: { min: 0, max: Math.max(400, defaults.np * 2), step: 1 },
    lw: { min: 0, max: Math.max(10, Math.ceil(defaults.lw * 2)), step: 0.5 },
    lp: { min: 0, max: Math.max(15, Math.ceil(defaults.lp * 2)), step: 0.5 },
    pr: { min: -20, max: 30, step: 5 },
    cg: { min: 0, max: 6, step: 0.5 },
  };
  return {
    month,
    companies,
    plus,
    salesMinor: [...payingOn(book, book.today).values()].reduce((a, b) => a + b, 0),
    costsMinor: costs?.value ?? null,
    costsMonth: costs?.month ?? null,
    /** Whether next month already has goals, which "Use as goals" would replace. */
    hasGoals: book.months.some((m) => m.month === addMonths(month, 1) && m.goals !== null),
    bankMinor: bank?.value ?? null,
    defaults,
    ranges,
  };
}
export type WhatIfView = ReturnType<typeof whatIfView>;

/** The lines that mean something: a kind nobody pays for has no price to project from. */
export const linesShown = ({ companies, plus, costsMinor }: WhatIfView): Line[] =>
  LINES.filter((line) => {
    if (line === 'nw' || line === 'lw') return companies !== null;
    if (line === 'np' || line === 'lp') return plus !== null;
    return line === 'pr' || costsMinor !== null;
  });

/** Today and the next 12 months: the artboard's formula. */
export function project(view: WhatIfView, lines: Lines) {
  let companies = view.companies?.count ?? 0;
  let plus = view.plus?.count ?? 0;
  let costs = view.costsMinor;
  let bank = view.bankMinor;
  let lowest = costs === null ? null : bank;
  const sales = [view.salesMinor];
  const spent = [costs];
  for (let i = 0; i < 12; i += 1) {
    companies = companies * (1 - lines.lw / 100) + (view.companies ? lines.nw : 0);
    plus = plus * (1 - lines.lp / 100) + (view.plus ? lines.np : 0);
    const sold = Math.round(
      (companies * (view.companies?.averageMinor ?? 0) + plus * (view.plus?.averageMinor ?? 0)) * (1 + lines.pr / 100),
    );
    if (costs !== null) costs = Math.round(costs * (1 + lines.cg / 100));
    sales.push(sold);
    spent.push(costs);
    if (costs !== null && bank !== null) {
      bank += sold - costs;
      lowest = Math.min(lowest ?? bank, bank);
    }
  }
  const last = sales[12] as number;
  return {
    months: Array.from({ length: 13 }, (_, i) => addMonths(view.month, i)),
    sales,
    costs: spent,
    salesMinor: last,
    profitMinor: costs === null ? null : last - costs,
    lowestMinor: lowest,
  };
}
export type Projection = ReturnType<typeof project>;

/** What "Use as goals" saves for next month; null without costs, as a profit goal cannot be known. */
export function goalsFor(view: WhatIfView, lines: Lines) {
  const { sales, costs } = project(view, lines);
  const [, salesMinor = 0] = sales;
  const [, cost = null] = costs;
  if (cost === null) return null;
  return {
    salesMinor,
    profitMinor: salesMinor - cost,
    newCompanies: view.companies ? lines.nw : 0,
    lostCompanies: Math.round(((view.companies?.count ?? 0) * lines.lw) / 100),
  };
}
export type WhatIfGoals = NonNullable<ReturnType<typeof goalsFor>>;

export const saveGoalsSchema = z.strictObject({
  goals: z.strictObject({
    salesMinor: z.int(),
    profitMinor: z.int(),
    newCompanies: z.int(),
    lostCompanies: z.int(),
  }),
  reason: z.string().max(500),
});

export const PRESETS = ['slow', 'raise', 'hire'] as const;
export type Preset = (typeof PRESETS)[number];

/** The three ready-made cases, each a stated change to today's lines (the page's "What this counts" says them). */
export function preset(view: WhatIfView, name: Preset): Lines {
  const from = view.defaults;
  const changed: Lines = {
    slow: { ...from, nw: Math.round(from.nw / 2), np: Math.round(from.np / 2), lw: from.lw + 1, lp: from.lp + 2 },
    raise: { ...from, pr: 10, lw: from.lw + 1 },
    hire: { ...from, nw: from.nw + 3, cg: from.cg + 1 },
  }[name];
  for (const line of LINES) changed[line] = Math.min(changed[line], view.ranges[line].max);
  return changed;
}

/** What the page draws and what it asks of its controller. */
export type WhatIfProps = {
  view: WhatIfView;
  lines: Lines;
  projection: Projection;
  onLine: (line: Line, value: number) => void;
  onPreset: (name: Preset) => void;
  onStartAgain: () => void;
  goals: WhatIfGoals | null;
  goalsMonth: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  saved: boolean;
};
