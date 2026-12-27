import { describe, expect, it } from 'vitest';
import { company, costs, emptyBook, fullBook, member, month } from './peopleBook.fixture.ts';
import { goalsFor, linesShown, preset, project, whatIfView, type Lines } from './whatIf.ts';

const still: Lines = { nw: 0, np: 0, lw: 0, lp: 0, pr: 0, cg: 0 };

describe('what if', () => {
  it('starts from the real book: averages, latest costs and bank, and the last finished months', () => {
    const view = whatIfView(fullBook);
    expect(view.companies).toEqual({ count: 3, averageMinor: 200_000 });
    expect(view.plus).toEqual({ count: 1, averageMinor: 5_000 });
    expect(view).toMatchObject({
      salesMinor: 605_000,
      costsMinor: 400_000,
      costsMonth: '2026-12',
      bankMinor: 1_000_000,
    });
    // October and November: one company and half a Plus member a month joined, nobody left.
    expect(view.defaults).toEqual({ nw: 1, np: 1, lw: 0, lp: 0, pr: 0, cg: 0 });
  });

  it("projects 12 months with the artboard's sum, and the lowest money in the bank", () => {
    const view = whatIfView(fullBook);
    const flat = project(view, still);
    expect(flat.sales).toHaveLength(13);
    expect(flat).toMatchObject({ salesMinor: 605_000, profitMinor: 205_000, lowestMinor: 1_000_000 });
    expect(flat.months[12]).toBe('2027-12');
    // One more company a month: 15 companies and the Plus member.
    expect(project(view, { ...still, nw: 1 }).salesMinor).toBe(3_005_000);
    expect(project(view, { ...still, pr: 10 }).salesMinor).toBe(665_500);
    // A tenth of the companies leave each month and costs grow: the bank goes down.
    const bad = project(view, { ...still, lw: 10, cg: 6 });
    expect(bad.salesMinor).toBeLessThan(200_000);
    expect(bad.lowestMinor).toBeLessThan(1_000_000);
  });

  it('knows no profit, bank figure or goal without costs or a bank balance', () => {
    const view = whatIfView({ ...fullBook, months: [] });
    expect(project(view, still)).toMatchObject({ profitMinor: null, lowestMinor: null });
    expect(goalsFor(view, still)).toBeNull();
    expect(linesShown(view)).not.toContain('cg');
    const noBank = whatIfView({ ...fullBook, months: [month('2026-12', { costs: costs(1) })] });
    expect(project(noBank, still).lowestMinor).toBeNull();
  });

  it('has no line for a kind nobody pays for, and no average for an empty book', () => {
    expect(whatIfView(emptyBook)).toMatchObject({ companies: null, plus: null });
    expect(linesShown(whatIfView({ ...emptyBook, plus: [member('p', '2026-12-01')] }))).toEqual(['np', 'lp', 'pr']);
    const free = whatIfView({ ...emptyBook, companies: [company('free', '2026-12-01', 0)] });
    expect(free.companies).toBeNull();
  });

  it("saves next month's sales, profit and company goals from the lines", () => {
    expect(goalsFor(whatIfView(fullBook), { ...still, nw: 2, lw: 10 })).toEqual({
      salesMinor: 945_000,
      profitMinor: 545_000,
      newCompanies: 2,
      lostCompanies: 0,
    });
  });

  it('changes the three ready-made cases from today, inside the sliders', () => {
    const view = whatIfView(fullBook);
    expect(preset(view, 'hire')).toMatchObject({ nw: 4, cg: 1 });
    expect(preset(view, 'raise')).toMatchObject({ pr: 10, lw: 1 });
    expect(preset(view, 'slow')).toMatchObject({ lw: 1, lp: 2 });
  });
});
