// The monthly report (AIV-P2-224, A-BizReport): one month beside the one before and its goals. Pure. A figure with no
// record is null, never 0. "Went well" and "needs work" follow one rule: better or worse than the month before, and
// reached or short of the goal.
import { gulfDay } from '@credalent/ops';
import { z } from 'zod';
import type { Book } from './book.ts';
import { customersIn, firstSale, keptPercent, movement, profitOf } from './figures.ts';
import { addMonths, closingDay, monthOf, monthsTo } from './months.ts';

export type RowId =
  'sales' | 'profit' | 'bank' | 'companies' | 'plus' | 'newCompanies' | 'lostCompanies' | 'kept' | 'answer' | 'aiCost';
export type Unit = 'money' | 'count' | 'percent' | 'minutes';
export type Row = {
  id: RowId;
  unit: Unit;
  value: number | null;
  previous: number | null;
  change: number | null;
  /** The change in percent, for sales. */
  changePercent: number | null;
  /** Against the month before; null when either is unknown. */
  verdict: 'better' | 'worse' | 'same' | null;
  goal: number | null;
  /** How far from the goal it is; 0 when reached; null without a goal or a figure. */
  short: number | null;
};

const paramsSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
});

/** The first month with anything in the records; this month when there is nothing. */
const firstMonth = (book: Book) =>
  [firstSale(book), ...book.months.map((m) => m.month), ...book.requests.map((r) => monthOf(gulfDay(r.createdAt)))]
    .filter((month): month is string => month !== null)
    .toSorted()[0] ?? monthOf(book.today);

/** The sales, customers and support figures of one month. */
function figuresOf(book: Book, month: string) {
  const first = firstSale(book);
  const sold = first !== null && month >= first;
  const counted = sold ? customersIn(book, month) : null;
  const plusKnown = book.plus.some((m) => m.startedOn <= closingDay(month, book.today));
  const answers = book.requests.flatMap((r) =>
    r.firstAnsweredAt && r.answerMinutes !== null && monthOf(gulfDay(r.firstAnsweredAt)) === month
      ? [r.answerMinutes]
      : [],
  );
  const goals = book.months.find((m) => m.month === month)?.goals ?? null;
  const values: Record<RowId, number | null> = {
    sales: sold ? movement(book, month).close : null,
    profit: profitOf(book, month),
    bank: book.months.find((m) => m.month === month)?.bankMinor ?? null,
    companies: counted?.companies ?? null,
    plus: counted && plusKnown ? counted.plus : null,
    newCompanies: counted?.joined.companies ?? null,
    lostCompanies: counted?.left.companies ?? null,
    kept: sold && month > (first as string) ? keptPercent(movement(book, month)) : null,
    answer: answers.length ? Math.round(answers.reduce((a, b) => a + b, 0) / answers.length) : null,
    // Only tokens are stored, not money per candidate.
    aiCost: null,
  };
  const targets: Partial<Record<RowId, number | null>> = {
    sales: goals?.salesMinor ?? null,
    profit: goals?.profitMinor ?? null,
    newCompanies: goals?.newCompanies ?? null,
    lostCompanies: goals?.lostCompanies ?? null,
  };
  return { values, targets };
}

const ROWS: [RowId, Unit, 'higher' | 'lower'][] = [
  ['sales', 'money', 'higher'],
  ['profit', 'money', 'higher'],
  ['bank', 'money', 'higher'],
  ['companies', 'count', 'higher'],
  ['plus', 'count', 'higher'],
  ['newCompanies', 'count', 'higher'],
  ['lostCompanies', 'count', 'lower'],
  ['kept', 'percent', 'higher'],
  ['answer', 'minutes', 'lower'],
  ['aiCost', 'money', 'lower'],
];
const OWNER_ROWS: readonly RowId[] = ['profit', 'bank'];

export function reportView(book: Book, params: unknown = {}, real = false) {
  const current = monthOf(book.today);
  const first = firstMonth(book);
  const asked = paramsSchema.parse(params).month;
  const month = asked && asked >= first && asked <= current ? asked : current;
  const previousMonth = addMonths(month, -1);
  const now = figuresOf(book, month);
  const before = figuresOf(book, previousMonth);

  const rows: Row[] = ROWS.filter(([id]) => book.money || !OWNER_ROWS.includes(id)).map(([id, unit, better]) => {
    const value = now.values[id];
    const previous = before.values[id];
    const goal = now.targets[id] ?? null;
    const change = value === null || previous === null ? null : value - previous;
    const gap = value === null || goal === null ? null : better === 'higher' ? goal - value : value - goal;
    return {
      id,
      unit,
      value,
      previous,
      change,
      changePercent: id === 'sales' && change !== null && previous ? Math.round((change / previous) * 100) : null,
      verdict:
        change === null ? null : change === 0 ? 'same' : change > 0 === (better === 'higher') ? 'better' : 'worse',
      goal,
      short: gap === null ? null : Math.max(gap, 0),
    };
  });

  const profit = rows.find((r) => r.id === 'profit')?.value ?? null;
  const earlier = book.months.filter((m) => m.month < month).map((m) => profitOf(book, m.month));
  const knownBefore = earlier.filter((p): p is number => p !== null);
  const first0 = firstSale(book);
  return {
    month,
    previousMonth,
    current: month === current,
    real,
    rows,
    hasGoals: rows.some((r) => r.goal !== null),
    profitNote:
      profit === null || profit === 0
        ? null
        : profit < 0
          ? ('loss' as const)
          : knownBefore.length && knownBefore.every((p) => p <= 0)
            ? ('firstProfit' as const)
            : ('profit' as const),
    salesPercent: rows.find((r) => r.id === 'sales')?.changePercent ?? null,
    well: rows.flatMap((r) => [
      ...(r.verdict === 'better' ? [{ row: r, why: 'change' as const }] : []),
      ...(r.short === 0 ? [{ row: r, why: 'goal' as const }] : []),
    ]),
    work: rows.flatMap((r) => [
      ...(r.verdict === 'worse' ? [{ row: r, why: 'change' as const }] : []),
      ...(r.short ? [{ row: r, why: 'goal' as const }] : []),
    ]),
    /** Sales month by month up to the report's month, from the first sale on. */
    sales: first0
      ? monthsTo(month, 12)
          .filter((m) => m >= first0)
          .map((m) => ({ month: m, value: movement(book, m).close }))
      : [],
    otherMonths: monthsTo(current, 11)
      .filter((m) => m >= first && m !== month)
      .toReversed(),
  };
}
export type ReportView = ReturnType<typeof reportView>;
