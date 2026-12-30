import { describe, expect, it } from 'vitest';
import { businessHomeView } from './businessHome.ts';
import { book, company, december, member, month } from './sales.fixture.ts';

const costs = {
  aiCloud: 2_000_000,
  cardFees: 400_000,
  support: 3_000_000,
  product: 9_000_000,
  marketing: 2_000_000,
  office: 600_000,
};
const goals = { salesMinor: 17_500_000, profitMinor: 0, newCompanies: 5, lostCompanies: 1 };
const request = (at: string, rating: 'poor' | 'fine' | 'great' | null, answeredAt: string | null = at) => ({
  createdAt: new Date(at),
  dueAt: new Date(at),
  firstAnsweredAt: answeredAt ? new Date(answeredAt) : null,
  closedAt: rating ? new Date(at) : null,
  teamReplies: 1,
  rating,
  ratedAt: rating ? new Date(at) : null,
  workspaceId: null,
  assigneeUserId: null,
  answerMinutes: 0,
  example: false,
});

const quiet = (id: string, minor: number) => company(id, [['2026-10-01', minor]], { activeDays: 0 });

describe('businessHomeView', () => {
  it('has no figure, not even zero, with no records', () => {
    const view = businessHomeView(book());
    expect(view.kpis.month).toEqual({ sales: null, profit: null, customers: null, kept: null, happy: null });
    expect(view.kpis.year).toEqual({ sales: null, profit: null, customers: null, kept: null, happy: null });
    expect(view).toMatchObject({ movement: null, goals: null, buys: null, talk: null, monthCount: 0 });
    expect(view.funnel).toMatchObject({ visits: null, signedUp: null, percent: null, plusJoined: null });
    expect(view.support).toEqual({ open: null, onTimePercent: null, costEach: null });
  });

  it('works out the month', () => {
    const view = businessHomeView(december({ months: [month({ costs, goals }), month({ month: '2026-11', costs })] }));
    expect(view.kpis.month.sales).toEqual({ value: 17_740_000, diff: 1_350_000, percent: 8 });
    expect(view.kpis.month.profit).toEqual({ value: 740_000, diff: 1_350_000 });
    expect(view.kpis.month.customers).toEqual({ value: 4, companies: 4, plus: 0, diff: 0 });
    expect(view.kpis.month.kept).toEqual({ value: 99, diff: null });
    expect(view.chart).toEqual({
      months: ['2026-11', '2026-12'],
      sales: [16_390_000, 17_740_000],
      costs: [17_000_000, 17_000_000],
    });
    expect(view.goals).toEqual([
      { key: 'sales', actual: 17_740_000, target: 17_500_000, gap: 0 },
      { key: 'newCompanies', actual: 1, target: 5, gap: 4 },
      { key: 'profit', actual: 740_000, target: 0, gap: 0 },
      { key: 'lost', actual: 1, target: 1, gap: 0 },
    ]);
  });

  it('adds up the months that exist for the whole year, and only the months with costs for profit', () => {
    const view = businessHomeView(december({ months: [month({ costs })] }));
    expect(view.monthCount).toBe(2);
    expect(view.firstMonth).toBe('2026-11');
    expect(view.kpis.year.sales).toEqual({ value: 16_390_000 + 17_740_000 });
    expect(view.kpis.year.profit).toEqual({ value: 740_000, months: 1 });
    expect(view.kpis.year.customers).toEqual({ value: 4, diff: 0 });
    expect(view.kpis.year.kept).toEqual({ value: 99, months: 1 });
  });

  it('shows a single month without a comparison', () => {
    const view = businessHomeView(book({ companies: [company('a', [['2026-12-01', 145_000]])] }));
    expect(view.kpis.month.sales).toEqual({ value: 145_000, diff: null, percent: null });
    expect(view.kpis.month.kept).toBeNull();
    expect(view.kpis.month.profit).toBeNull();
  });

  // SAFETY: mutation check: `book.money ?` removed from profit and the chart's costs -> this test failed
  it('gives a role without money no profit, cost or profit goal, whatever the months hold', () => {
    const view = businessHomeView(
      december({ money: false, months: [month({ costs, goals })], requests: [request('2026-12-02T08:00:00Z', null)] }),
    );
    expect(view.kpis.month.profit).toBeNull();
    expect(view.kpis.year.profit).toBeNull();
    expect(view.chart.costs).toBeNull();
    expect(view.goals?.map((g) => g.key)).toEqual(['sales', 'newCompanies', 'lost']);
    expect(view.support.costEach).toBeNull();
  });

  it('counts the ratings that are fine or great, by the Gulf month they were given', () => {
    const view = businessHomeView(
      book({
        months: [month({ costs })],
        requests: [
          request('2026-12-02T08:00:00Z', 'great'),
          request('2026-12-03T08:00:00Z', 'fine'),
          request('2026-12-04T08:00:00Z', 'poor'),
          // 30 November 21:00 UTC is 1 December in the Gulf.
          request('2026-11-30T21:00:00Z', 'great'),
          request('2026-12-05T08:00:00Z', null, '2026-12-06T08:00:00Z'),
        ],
      }),
    );
    expect(view.kpis.month.happy).toEqual({ percent: 75, rated: 4, diff: null });
    expect(view.support).toEqual({ open: 1, onTimePercent: 80, costEach: 600_000 });
  });

  it('names at most four: trials ending within 7 days first, then paying companies with no work this week', () => {
    const view = businessHomeView(
      book({
        companies: [
          quiet('small', 100_000),
          company('later', [], { trialEndsOn: '2027-01-03' }),
          company('sunday', [], { trialEndsOn: '2027-01-02' }),
          company('today', [], { trialEndsOn: '2026-12-26' }),
          company('over', [], { trialEndsOn: '2026-12-25' }),
          quiet('big', 900_000),
          quiet('middle', 500_000),
          company('unknown', [['2026-10-01', 990_000]], { activeDays: null }),
          company('suspended', [['2026-10-01', 990_000]], { activeDays: 0, active: false }),
        ],
      }),
    );
    expect(view.talk?.map((c) => [c.id, c.reason])).toEqual([
      ['today', 'trial'],
      ['sunday', 'trial'],
      ['big', 'quiet'],
      ['middle', 'quiet'],
    ]);
  });

  it('still names a trial on its last UTC day just after midnight Gulf time', () => {
    const view = businessHomeView(
      book({
        today: '2026-12-27',
        trialToday: '2026-12-26',
        companies: [company('today', [], { trialEndsOn: '2026-12-26' })],
      }),
    );
    expect(view.talk?.map((c) => c.id)).toEqual(['today']);
  });

  it('counts visit to sale from the visits and the companies that joined this month', () => {
    const view = businessHomeView(
      december({
        visits: [
          { month: '2026-12', audience: 'company', source: 'search', example: false, visits: 40, signUps: 1 },
          { month: '2026-12', audience: 'candidate', source: 'search', example: false, visits: 900, signUps: 9 },
        ],
        plus: [member('p1', '2026-12-02'), member('p2', '2026-10-02')],
      }),
    );
    expect(view.funnel).toEqual({ visits: 40, signedUp: 1, paying: 1, percent: 100, plusJoined: 1 });
  });
});
