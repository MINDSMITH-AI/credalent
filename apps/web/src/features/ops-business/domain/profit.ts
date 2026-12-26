// What the Profit and cash page shows (AIV-P2-223, A-BizProfit). Pure; money is integer minor units in AED, before VAT.
import { COST_KEYS, DIRECT_COSTS, type CostKey } from '@credalent/ops';
import type { Book } from './book.ts';
import { costsOf, customersIn, firstSale, payingOn, profitOf } from './figures.ts';
import { addMonths, closingDay, monthOf, monthsTo } from './months.ts';

export type SafeFor = { kind: 'months'; months: number } | { kind: 'growing' };

export function profitView(book: Book) {
  const month = monthOf(book.today);
  const first = firstSale(book);
  // Before the first sale there is nothing to take costs from, so there is no profit figure either.
  const soldIn = (m: string) => first !== null && m >= first;
  const profitIn = (m: string) => (soldIn(m) ? profitOf(book, m) : null);

  const costs = book.months.find((m) => m.month === month)?.costs ?? null;
  const totalMinor = costsOf(book, month);
  const paying = payingOn(book, closingDay(month, book.today));
  const salesMinor = soldIn(month) ? [...paying.values()].reduce((total, n) => total + n, 0) : null;
  const per100 = (minor: number) => (salesMinor ? Math.round((minor / salesMinor) * 100) : null);

  const profitMinor = profitIn(month);
  const directMinor = costs ? DIRECT_COSTS.reduce((total, key) => total + costs[key], 0) : null;
  const leftMinor = salesMinor !== null && directMinor !== null ? salesMinor - directMinor : null;
  const previousMonth = addMonths(month, -1);
  const previousMinor = profitIn(previousMonth);
  // The newest balance typed, up to this month.
  const bank = book.months.findLast((m) => m.month <= month && m.bankMinor !== null);

  let safeFor: SafeFor | null = null;
  if (salesMinor !== null && totalMinor !== null && bank && bank.bankMinor !== null) {
    // What the bank loses a month if half the sales stop and the costs stay.
    const burn = totalMinor - salesMinor / 2;
    safeFor =
      burn <= 0 ? { kind: 'growing' } : { kind: 'months', months: Math.max(0, Math.floor(bank.bankMinor / burn)) };
  }

  // Companies and Plus members cannot be told apart in the costs, so both are one "new customer".
  const came = customersIn(book, month).joined;
  const newCustomers = came.companies + came.plus;
  let toWin: { costMinor: number; paybackMonths: number | null } | null = null;
  if (costs && newCustomers > 0) {
    const costMinor = Math.round(costs.marketing / newCustomers);
    const perCustomer = leftMinor !== null && paying.size > 0 ? leftMinor / paying.size : 0;
    toWin = { costMinor, paybackMonths: perCustomer > 0 ? Math.round((costMinor / perCustomer) * 10) / 10 : null };
  }

  const history = monthsTo(month, 12)
    .filter(soldIn)
    .map((m) => ({ month: m, profitMinor: profitIn(m) }));

  return {
    month,
    profitMinor,
    previous: previousMinor === null ? null : { month: previousMonth, profitMinor: previousMinor },
    direct: leftMinor !== null && salesMinor ? { percent: per100(leftMinor) as number, amountMinor: leftMinor } : null,
    bank: bank && bank.bankMinor !== null ? { month: bank.month, minor: bank.bankMinor } : null,
    safeFor,
    waterfall:
      costs && salesMinor !== null && profitMinor !== null
        ? [
            { key: 'sales' as const, value: salesMinor, kind: 'total' as const },
            ...COST_KEYS.map((key: CostKey) => ({ key, value: -costs[key] || 0, kind: 'change' as const })),
            { key: 'profit' as const, value: profitMinor, kind: 'total' as const },
          ]
        : null,
    history: history.some((m) => m.profitMinor !== null) ? history : [],
    costs:
      costs && totalMinor !== null
        ? {
            rows: COST_KEYS.map((key) => ({ key, amountMinor: costs[key], per100: per100(costs[key]) })),
            totalMinor,
            per100: per100(totalMinor),
          }
        : null,
    toWin,
  };
}
export type ProfitView = ReturnType<typeof profitView>;
