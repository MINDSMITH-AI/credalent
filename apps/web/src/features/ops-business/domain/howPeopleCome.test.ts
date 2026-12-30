import { describe, expect, it } from 'vitest';
import { howPeopleComeView } from './howPeopleCome.ts';
import { company, emptyBook, fullBook, member } from './peopleBook.fixture.ts';

const path = (steps: { id: string; people: number | null; of100: number | null }[]) =>
  steps.map((s) => [s.id, s.people, s.of100 === null ? null : Math.round(s.of100 * 10) / 10]);

describe('how people come', () => {
  it("counts this month's two paths, with how many of 100 go on", () => {
    const view = howPeopleComeView(fullBook);
    expect(path(view.companies)).toEqual([
      ['visited', 200, null],
      ['trial', 1, 0.5],
      ['used', 1, 100],
      ['pays', 1, 100],
    ]);
    expect(path(view.candidates)).toEqual([
      ['visited', 1000, null],
      ['account', 112, 11.2],
      ['applied', null, null],
      ['sawPlus', null, null],
      ['joined', 0, null],
    ]);
  });

  // SAFETY: mutation check: removed `people > before` from `steps` -> this test failed
  it('has no share where more go on than came before (AIV-P2-237)', () => {
    const visits = [
      {
        month: '2026-12',
        audience: 'company' as const,
        source: 'search' as const,
        visits: 5,
        signUps: 0,
        example: false,
      },
    ];
    const companies = Array.from({ length: 10 }, (_, i) => company(`c${i}`, '2026-12-02', 1));
    const view = howPeopleComeView({ ...fullBook, visits, companies });
    expect(view.companies[1]).toMatchObject({ id: 'trial', people: 10, of100: null });
  });

  it('has no figure where there is no record, never 0', () => {
    const view = howPeopleComeView(emptyBook);
    for (const step of [...view.companies, ...view.candidates]) expect([step.id, step.people]).toEqual([step.id, null]);
    expect(view.trials).toBeNull();
    expect(view.daysToPay).toBeNull();
    expect(view.sources).toMatchObject({ showVisits: false, showCustomers: false, showSpend: false });
  });

  it('counts a trial as running through its last UTC day, just after midnight Gulf time', () => {
    const trial = company('trial', '2026-12-20', 0, { trialEndsOn: '2026-12-30' });
    const view = howPeopleComeView({ ...fullBook, today: '2026-12-31', trialToday: '2026-12-30', companies: [trial] });
    expect(view.trials?.running).toBe(1);
  });

  it('does not know week one for a company older than a week', () => {
    const view = howPeopleComeView({ ...fullBook, companies: [company('old', '2026-12-02', 1)] });
    expect(view.companies[2]).toMatchObject({ id: 'used', people: null });
    // With no count to go on from, there is no rate either.
    expect(view.companies[3]?.of100).toBeNull();
  });

  it('works out each source, its spend and its price for a new company', () => {
    const { sources, trials, daysToPay } = howPeopleComeView(fullBook);
    expect(sources.rows.find((r) => r.id === 'search')).toEqual({
      id: 'search',
      visits: 200,
      customers: 1,
      spentMinor: 90_000,
      perCustomerMinor: 90_000,
    });
    expect(sources.rows.find((r) => r.id === 'partners')).toMatchObject({
      visits: 1000,
      customers: 0,
      spentMinor: 10_000,
      perCustomerMinor: null,
    });
    expect(sources.rows.find((r) => r.id === 'linkedin')?.spentMinor).toBeNull();
    expect(sources).toMatchObject({ spentMinor: 100_000, unknown: 0, dearest: null });
    expect(trials).toEqual({ running: 1, nextEndsOn: '2026-12-30', needHelp: 1 });
    expect(daysToPay).toBe(0);
  });

  it('gives no source a price while a new company has no source recorded', () => {
    const strangers = fullBook.companies
      .filter((c) => c.source === 'search')
      .map((c) => ({ ...c, id: 'x', source: null }));
    const { sources } = howPeopleComeView({ ...fullBook, companies: [...fullBook.companies, ...strangers] });
    expect(sources).toMatchObject({ unknown: 1, dearest: null });
    expect(sources.rows.map((r) => r.perCustomerMinor)).toEqual(sources.rows.map(() => null));
  });

  // SAFETY: mutation check: removed book.money from the spend, and removed !pilot from sales -> this test failed both times
  it('gives no spend to a reader who may not see money, and no price or sale in the pilot', () => {
    expect(howPeopleComeView({ ...fullBook, money: false }).sources).toMatchObject({
      showSpend: false,
      spentMinor: null,
      money: false,
    });
    const pilot = howPeopleComeView({ ...fullBook, pilot: true, money: false });
    expect(pilot.companies.find((s) => s.id === 'pays')?.people).toBeNull();
    expect(pilot.candidates.find((s) => s.id === 'joined')?.people).toBeNull();
    expect(pilot.sources).toMatchObject({ showCustomers: false, showSpend: false });
    expect(pilot.daysToPay).toBeNull();
  });

  it('holds with about 40 companies and 1,200 Plus members', () => {
    const companies = Array.from({ length: 40 }, (_, i) => company(`c${i}`, '2026-12-01', 1_000));
    const plus = Array.from({ length: 1200 }, (_, i) => member(`p${i}`, '2026-12-02'));
    const view = howPeopleComeView({ ...fullBook, companies, plus });
    expect(view.candidates.at(-1)?.people).toBe(1200);
    expect(view.sources.unknown).toBe(40);
  });
});
