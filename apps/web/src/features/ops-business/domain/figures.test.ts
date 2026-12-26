import { describe, expect, it } from 'vitest';
import { onlyReal, type Book, type Company } from './book.ts';
import { december as costed } from './book.fixture.ts';
import { closingDay, monthsTo } from './months.ts';
import { customersIn, firstSale, history, keptPercent, movement, profitOf } from './figures.ts';

const company = (id: string, steps: [string, number][], endsOn: string | null = null): Company => ({
  id,
  name: id,
  example: false,
  joinedOn: '2026-01-01',
  active: true,
  trialEndsOn: null,
  members: 3,
  jobs: 1,
  activeDays: 5,
  source: null,
  sales: {
    workspaceId: id,
    startsOn: steps[0]?.[0] ?? '2026-01-01',
    endsOn,
    steps: steps.map(([from, netMinor]) => ({ from, planId: 'p', planName: 'Team', netMinor, planMinor: netMinor })),
  },
});
const plus = (id: string, startedOn: string, endedOn: string | null = null) => ({
  id,
  startedOn,
  endedOn,
  netMinor: 4667,
  leaveReason: null,
  example: false,
});
const book = (over: Partial<Book> = {}): Book => ({
  today: '2026-12-26',
  pilot: false,
  money: true,
  companies: [
    company('stays', [['2026-10-01', 145_000]]),
    company('grows', [
      ['2026-10-05', 145_000],
      ['2026-12-10', 395_000],
    ]),
    company('shrinks', [
      ['2026-10-05', 395_000],
      ['2026-12-01', 145_000],
    ]),
    company('leaves', [['2026-10-05', 145_000]], '2026-12-15'),
    company('joins', [['2026-12-20', 145_000]]),
    company('starts later', [['2026-12-28', 145_000]]),
  ],
  plus: [plus('p1', '2026-11-03'), plus('p2', '2026-11-04', '2026-12-04')],
  months: [],
  visits: [],
  requests: [],
  team: [],
  decisionOn: null,
  ...over,
});

const request = (assigneeUserId: string, example: boolean) => ({ assigneeUserId, example }) as Book['requests'][number];

describe('movement', () => {
  // SAFETY: mutation check: dropped the `left` loop in movement -> this test failed
  it('Scenario: the movement numbers add up to the closing sales', () => {
    const december = movement(book(), '2026-12');
    expect(december).toEqual({
      month: '2026-12',
      open: 839_334,
      added: 145_000,
      more: 250_000,
      less: -250_000,
      left: -149_667,
      close: 834_667,
    });
    const { open, added, more, less, left, close } = december;
    expect(open + added + more + less + left).toBe(close);
  });

  it('leaves new customers out of the money that stays', () => {
    expect(keptPercent(movement(book(), '2026-12'))).toBe(82);
    expect(keptPercent(movement(book(), '2026-10'))).toBeNull();
  });

  it('starts the history at the first sale, and has none when nobody ever paid', () => {
    expect(history(book()).map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(history(book({ companies: [], plus: [] }))).toEqual([]);
    expect(firstSale(book({ companies: [company('later', [['2027-01-01', 1]])], plus: [] }))).toBeNull();
  });
});

it('counts who came and left in the month', () => {
  expect(customersIn(book(), '2026-12')).toEqual({
    month: '2026-12',
    companies: 4,
    plus: 1,
    joined: { companies: 1, plus: 0 },
    left: { companies: 1, plus: 1 },
  });
});

// SAFETY: mutation check: read missing costs as 0 in profitOf -> this test failed
it('Scenario: a month without costs has no profit figure', () => {
  expect(profitOf(book(), '2026-12')).toBeNull();
});

// SAFETY: mutation check: removed the first-sale guard from profitOf -> this test failed (a loss of the whole costs)
it('Scenario: costs typed before the first sale are not shown as a loss', () => {
  const months = [costed, { ...costed, month: '2026-09' }];
  expect(profitOf(book({ companies: [], plus: [], months }), '2026-12')).toBeNull();
  expect(profitOf(book({ months }), '2026-09')).toBeNull();
  expect(profitOf(book({ months }), '2026-12')).toBe(834_667 - 17_000_000);
});

it('reads a finished month on its last day and the running one today, across a year end', () => {
  expect(closingDay('2026-02', '2026-12-26')).toBe('2026-02-28');
  expect(closingDay('2026-12', '2026-12-26')).toBe('2026-12-26');
  expect(monthsTo('2027-01', 3)).toEqual(['2026-11', '2026-12', '2027-01']);
});

it('leaves the example rows out when asked for real numbers only', () => {
  const mixed = book({ companies: [{ ...company('demo', [['2026-10-01', 1]]), example: true }] });
  expect(onlyReal(mixed).companies).toEqual([]);

  const staff = ['invented', 'real', 'new'].map((id) => ({ id, name: id }));
  const helped = book({
    team: staff,
    requests: [request('invented', true), request('real', true), request('real', false)],
  });
  expect(onlyReal(helped).team.map((m) => m.id)).toEqual(['real', 'new']);
});
