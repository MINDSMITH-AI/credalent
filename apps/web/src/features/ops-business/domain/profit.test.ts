import { describe, expect, it } from 'vitest';
import { book, company, december, member } from './book.fixture.ts';
import { profitView } from './profit.ts';

// Sales of AED 177,400 in December, from one company that started in November.
const sold = company('Gulf Talent Partners', [['2026-11-01', 17_740_000]]);

const safeForAt = (netMinor: number) =>
  profitView(book({ companies: [company('a', [['2026-12-01', netMinor]])], months: [december] })).safeFor;

describe('profitView', () => {
  it('Scenario: Profit and cash for an Owner', () => {
    const view = profitView(book({ companies: [sold], months: [december] }));
    expect(view.profitMinor).toBe(740_000);
    expect(view.direct).toEqual({ percent: 76, amountMinor: 13_510_000 });
    expect(view.safeFor).toEqual({ kind: 'months', months: 15 });
    expect(view.bank).toEqual({ month: '2026-12', minor: 124_000_000 });
    expect(view.waterfall?.map((step) => step.value)).toEqual([
      17_740_000, -1_840_000, -290_000, -2_100_000, -8_200_000, -3_150_000, -1_420_000, 740_000,
    ]);
    expect(view.costs?.totalMinor).toBe(17_000_000);
    expect(view.costs?.per100).toBe(96);
    expect(view.costs?.rows.map((row) => row.per100)).toEqual([10, 2, 12, 46, 18, 8]);
    // November had no costs typed, so it has no profit figure.
    expect(view.previous).toBeNull();
    expect(view.history).toEqual([
      { month: '2026-11', profitMinor: null },
      { month: '2026-12', profitMinor: 740_000 },
    ]);
  });

  // SAFETY: mutation check: read missing costs as 0 in costsOf (figures.ts) -> this test failed
  it('says nothing about a month without costs', () => {
    const view = profitView(book({ companies: [sold] }));
    expect(view).toMatchObject({ profitMinor: null, direct: null, safeFor: null, waterfall: null, costs: null });
    expect(view).toMatchObject({ bank: null, toWin: null, history: [] });
  });

  it('has no sales figure, and so no profit, before anyone ever paid', () => {
    expect(profitView(book())).toMatchObject({ profitMinor: null, direct: null, safeFor: null, history: [] });
    const costsOnly = profitView(book({ months: [december] }));
    expect(costsOnly).toMatchObject({ profitMinor: null, direct: null, safeFor: null, waterfall: null, history: [] });
    // What was typed is still shown, with no "of AED 100 sold".
    expect(costsOnly.costs?.per100).toBeNull();
    expect(costsOnly.bank?.minor).toBe(124_000_000);
  });

  it('says cash is not shrinking when half the sales still cover the costs', () => {
    expect(safeForAt(34_000_000)).toEqual({ kind: 'growing' });
    expect(safeForAt(40_000_000)).toEqual({ kind: 'growing' });
    expect(safeForAt(33_999_998)).toEqual({ kind: 'months', months: 124_000_000 });
  });

  it('is 0 months, never a negative number, with an overdrawn bank', () => {
    const view = profitView(book({ companies: [sold], months: [{ ...december, bankMinor: -5 }] }));
    expect(view.safeFor).toEqual({ kind: 'months', months: 0 });
  });

  it('uses the newest bank balance typed up to this month, never a later one', () => {
    const view = profitView(
      book({
        months: [
          { ...december, month: '2026-10', bankMinor: 7 },
          { ...december, month: '2026-11', bankMinor: null },
          { ...december, month: '2027-01', bankMinor: 9 },
        ],
      }),
    );
    expect(view.bank).toEqual({ month: '2026-10', minor: 7 });
  });

  it('divides marketing by the new customers, and pays it back from what is left after direct costs', () => {
    const view = profitView(
      book({ companies: [sold], plus: [member('p1', '2026-12-02'), member('p2', '2026-12-03')], months: [december] }),
    );
    // AED 31,500 over two new members.
    expect(view.toWin?.costMinor).toBe(1_575_000);
    // Three customers, (17,749,334 - 4,230,000) / 3 = 4,506,445 a month each.
    expect(view.toWin?.paybackMonths).toBe(0.3);
    // Nobody new: not available, never 0.
    expect(profitView(book({ companies: [sold], months: [december] })).toWin).toBeNull();
  });

  it('works with about 40 companies and 1,200 members', () => {
    const view = profitView(
      book({
        companies: Array.from({ length: 40 }, (_, i) => company(`c${i}`, [['2026-01-01', 100_000]])),
        plus: Array.from({ length: 1200 }, (_, i) => member(`p${i}`, '2026-02-01')),
        months: [december],
      }),
    );
    expect(view.history).toHaveLength(12);
    expect(view.profitMinor).toBe(40 * 100_000 + 1200 * 4667 - 17_000_000);
  });
});
