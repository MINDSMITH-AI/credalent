import { describe, expect, it } from 'vitest';
import { book, company, member } from './book.fixture.ts';
import { customersView, healthOf } from './customers.ts';

const left = (id: string, endedOn: string, leaveReason: 'found_job' | 'too_expensive' | null) =>
  member(id, '2026-01-01', { endedOn, leaveReason });

describe('customersView', () => {
  it('counts trial days on the UTC day, as the workspaces list does, either side of midnight Gulf time', () => {
    const companies = [company('trial', [], { trialEndsOn: '2027-01-12' })];
    const daysLeft = (today: string, trialToday: string) =>
      customersView(book({ today, trialToday, companies })).companies[0]?.trialDaysLeft;
    // 30 Dec 00:30 Gulf is still 29 Dec in UTC; from 04:00 Gulf both read 30 Dec.
    expect(daysLeft('2026-12-30', '2026-12-29')).toBe(14);
    expect(daysLeft('2026-12-30', '2026-12-30')).toBe(13);
  });

  it('counts who pays, who came and who left, against the month before', () => {
    const view = customersView(
      book({
        companies: [company('stays', [['2026-11-01', 100]]), company('joins', [['2026-12-01', 100]])],
        plus: [member('p1', '2026-11-03', { endedOn: '2026-12-04' }), member('p2', '2026-12-05')],
      }),
    );
    expect(view.totals).toEqual({
      paying: 3,
      change: 1,
      previousMonth: '2026-11',
      companies: { now: 2, came: 1, left: 0 },
      plus: { now: 1, came: 1, left: 1 },
    });
  });

  it('has no figure at all without a sale', () => {
    const view = customersView(book({ companies: [company('free')] }));
    expect(view).toMatchObject({ totals: null, leaving: null, companies: [] });
    expect(view.cohorts).toEqual({ companies: [], plus: [] });
  });

  it('has no change in the first month of sales', () => {
    expect(customersView(book({ plus: [member('p', '2026-12-01')] })).totals?.change).toBeNull();
  });

  it('follows each starting month, with months that have not come left empty', () => {
    const view = customersView(
      book({
        plus: [
          member('a', '2026-10-02'),
          member('b', '2026-10-02', { endedOn: '2026-11-10' }),
          member('c', '2026-12-01'),
          // Left in the month it joined: never a customer at a month's end.
          member('d', '2026-10-01', { endedOn: '2026-10-20' }),
          // Older than the table: not counted again as a new October customer.
          member('old', '2026-01-01'),
        ],
      }),
    );
    expect(view.cohorts.plus.filter((row) => row.month >= '2026-10')).toEqual([
      { month: '2026-10', kept: [100, 50, 50, null, null, null] },
      { month: '2026-12', kept: [100, null, null, null, null, null] },
    ]);
    expect(view.cohorts.plus.map((row) => row.month)).not.toContain('2026-01');
  });

  it('shares out why Plus members left in the last three months', () => {
    const view = customersView(
      book({
        plus: [
          left('a', '2026-10-01', 'found_job'),
          left('b', '2026-12-20', 'found_job'),
          left('c', '2026-11-20', 'too_expensive'),
          left('d', '2026-11-21', null),
          left('before', '2026-09-30', 'too_expensive'),
          // An end still to come has not happened.
          left('later', '2026-12-31', 'too_expensive'),
        ],
      }),
    );
    expect(view.leaving).toEqual([
      { reason: 'found_job', percent: 50 },
      { reason: 'too_expensive', percent: 25 },
      { reason: 'none', percent: 25 },
    ]);
  });

  it('lists paying and trial companies, most urgent first', () => {
    expect([null, 0, 1, 2, 3].map(healthOf)).toEqual(['unknown', 'may_leave', 'watch', 'watch', 'healthy']);
    const view = customersView(
      book({
        companies: [
          company('Healthy', [['2026-11-01', 100]]),
          company('Quiet', [['2026-11-01', 100]], { activeDays: 0 }),
          company('Trial', [], { trialEndsOn: '2026-12-28', activeDays: 2 }),
          company('Trial over', [], { trialEndsOn: '2026-12-25' }),
          company('Not begun', [['2027-01-01', 100]]),
        ],
      }),
    );
    expect(view.companies.map((c) => [c.name, c.health, c.netMinor, c.trialDaysLeft])).toEqual([
      ['Quiet', 'may_leave', 100, null],
      ['Trial', 'watch', null, 2],
      ['Healthy', 'healthy', 100, null],
    ]);
  });
});
