import { describe, expect, it } from 'vitest';
import { book, company, december, member } from './sales.fixture.ts';
import { salesView, short } from './sales.ts';

describe('salesView', () => {
  it('has no figure at all with no records', () => {
    const view = salesView(book());
    expect(view).toMatchObject({ months: [], sales: null, yearly: null, average: null, newSales: null });
    expect(view).toMatchObject({ buys: null, sources: null, flows: [], changePercent: null, cameForEachLost: null });
  });

  it('adds why sales changed up to the fils', () => {
    const view = salesView(december());
    expect(view.months.at(-1)).toEqual({
      month: '2026-12',
      open: 16_390_000,
      added: 1_520_000,
      more: 390_000,
      less: -120_000,
      left: -440_000,
      close: 17_740_000,
    });
    expect(view.sales).toBe(17_740_000);
    expect(view.yearly).toBe(212_880_000);
    expect(view.changePercent).toBe(8);
    expect(view.average).toBe(4_435_000);
    expect(view.newSales).toEqual({ minor: 1_520_000, companies: 1, plus: 0 });
    expect(view.flows[0]).toEqual({ month: '2026-12', came: 1_910_000, went: -560_000 });
    expect(view.cameForEachLost).toBeCloseTo((17_740_000 - 16_390_000 + 560_000 + 16_390_000) / 560_000);
  });

  it('splits what people buy into plans, Plus and extras that add up to the total', () => {
    const view = salesView(december({ plus: [member('p1', '2026-12-01')] }));
    const rows = view.buys ?? [];
    expect(rows.map((r) => [r.key, r.minor, r.count, r.change])).toEqual([
      ['plan:Business', 15_800_000, 2, 1],
      ['plan:Team', 1_850_000, 2, -1],
      ['plus', 4667, 1, 1],
      ['extras', 90_000, 1, 1],
    ]);
    expect(rows.reduce((sum, r) => sum + r.minor, 0)).toBe(view.sales);
    expect(view.sources).toEqual({ total: 1_520_000, rows: [{ source: 'search', minor: 1_520_000 }] });
  });

  it('keeps a company with no recorded source apart, and leaves Plus out of the sources', () => {
    const view = salesView(
      book({ companies: [company('a', [['2026-12-01', 145_000]])], plus: [member('p1', '2026-12-01')] }),
    );
    expect(view.sources).toEqual({ total: 145_000, rows: [{ source: 'unknown', minor: 145_000 }] });
    expect(view.changePercent).toBeNull();
    expect(view.cameForEachLost).toBeNull();
  });

  it('holds with 40 companies and 1,200 Plus members', () => {
    const view = salesView(
      book({
        companies: Array.from({ length: 40 }, (_, i) => company(`c${i}`, [['2026-03-01', 145_000]])),
        plus: Array.from({ length: 1200 }, (_, i) => member(`p${i}`, '2026-04-01')),
      }),
    );
    expect(view.sales).toBe(40 * 145_000 + 1200 * 4667);
    expect(view.months).toHaveLength(10);
  });

  it('writes a chart figure short', () => {
    expect([short(16_390_000), short(-120_000), short(0)]).toEqual(['163.9k', '-1.2k', '0']);
  });
});
