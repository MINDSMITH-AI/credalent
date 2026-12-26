import { describe, expect, it } from 'vitest';
import { costs, emptyBook, fullBook, month } from './peopleBook.fixture.ts';
import { reportView } from './report.ts';

const request = (firstAnsweredAt: string, answerMinutes: number) => ({
  createdAt: new Date(firstAnsweredAt),
  dueAt: new Date(firstAnsweredAt),
  firstAnsweredAt: new Date(firstAnsweredAt),
  closedAt: null,
  teamReplies: 1,
  rating: null,
  ratedAt: null,
  workspaceId: null,
  assigneeUserId: null,
  answerMinutes,
  example: false,
});
const book = {
  ...fullBook,
  requests: [request('2026-11-10T08:00:00Z', 24), request('2026-12-10T08:00:00Z', 18)],
};
const row = (view: ReturnType<typeof reportView>, id: string) =>
  view.rows.find((r) => r.id === id) as ReturnType<typeof reportView>['rows'][number];

describe('monthly report', () => {
  it('sets the month beside the one before and its goal', () => {
    const view = reportView(book);
    expect([view.month, view.previousMonth]).toEqual(['2026-12', '2026-11']);
    expect(row(view, 'sales')).toMatchObject({
      value: 605_000,
      previous: 305_000,
      changePercent: 98,
      verdict: 'better',
      goal: 600_000,
      short: 0,
    });
    expect(row(view, 'profit')).toMatchObject({ value: 205_000, previous: 105_000, goal: 300_000, short: 95_000 });
    expect(row(view, 'bank')).toMatchObject({ value: 1_000_000, previous: 900_000, goal: null, short: null });
    expect(row(view, 'newCompanies')).toMatchObject({ value: 1, goal: 2, short: 1 });
    // Fewer minutes is better.
    expect(row(view, 'answer')).toMatchObject({ value: 18, previous: 24, verdict: 'better' });
    expect(row(view, 'aiCost')).toMatchObject({ value: null, previous: null });
    expect(view.profitNote).toBe('profit');
    expect(view.work).toContainEqual({ row: row(view, 'profit'), why: 'goal' });
    expect(view.well).toContainEqual({ row: row(view, 'sales'), why: 'change' });
  });

  it('calls a month the first in profit only after months without one', () => {
    const dear = month('2026-11', { costs: costs(500_000) });
    const loss = { ...book, months: [dear, ...book.months.slice(1)] };
    expect(reportView(loss).profitNote).toBe('firstProfit');
  });

  // SAFETY: mutation check: removed the book.money filter from the rows -> this test failed
  it('leaves profit and cash out for a reader who may not see them', () => {
    const ids = reportView({ ...book, money: false }).rows.map((r) => r.id);
    expect(ids).toContain('sales');
    expect(ids).not.toContain('profit');
    expect(ids).not.toContain('bank');
  });

  it('opens an earlier month from the address and refuses a month it does not have', () => {
    expect(reportView(book, { month: '2026-11' }).month).toBe('2026-11');
    for (const asked of ['2027-01', '2020-01', '2026-13', 'x', ['2026-11']])
      expect(reportView(book, { month: asked }).month).toBe('2026-12');
    expect(reportView(book, { month: '2026-11' }).otherMonths).toEqual(['2026-12', '2026-10']);
  });

  it('is all "not yet available" for an empty book, and compares nothing with one month', () => {
    const empty = reportView(emptyBook);
    expect(empty.rows.every((r) => r.value === null && r.change === null)).toBe(true);
    expect(empty).toMatchObject({ sales: [], otherMonths: [], hasGoals: false, profitNote: null, salesPercent: null });
    const one = reportView(book, { month: '2026-10' });
    expect(row(one, 'sales')).toMatchObject({ previous: null, verdict: null });
    expect(one.sales).toEqual([{ month: '2026-10', value: 105_000 }]);
  });
});
