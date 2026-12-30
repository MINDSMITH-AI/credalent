import { describe, expect, it } from 'vitest';
import { book, company } from '../../ops-business/domain/sales.fixture.ts';
import { billingOverview } from './billingOverview.ts';
import { rowFixture } from './invoices.fixture.ts';

// AIV-P5-053. Synthetic customers and figures.
const held = (workspaceId: string, over: { period?: 'monthly' | 'yearly'; endsOn?: string } = {}) => ({
  workspaceId,
  subscription: {
    id: 'sub-1',
    planId: 'team',
    planName: 'Team',
    members: 10,
    period: over.period ?? ('monthly' as const),
    renewsOn: '2027-01-01',
    endsOn: over.endsOn ?? null,
    pending: null,
    basedOn: 1,
  },
});

describe('the Billing page', () => {
  const companies = [
    company('Gulf Talent Partners', [['2026-11-01', 145_000]], { members: 5 }),
    company('Example Retail Group', [['2026-11-01', 395_000]]),
    company('Demo Hiring Co', [['2026-11-01', 145_000]], { example: true }),
    company('Sample Logistics LLC', [], { trialEndsOn: '2026-12-30' }),
  ];
  const late = rowFixture({
    workspaceId: 'Example Retail Group',
    overdueDays: 10,
    totalMinor: 414_750,
    creditedMinor: 14_750,
    credited: 'part',
  });

  it('lists each subscription with what it pays, and says whose invoice is overdue', () => {
    const view = billingOverview(
      book({ companies }),
      [held('Gulf Talent Partners'), held('Example Retail Group', { period: 'yearly' }), held('Demo Hiring Co')],
      [late, rowFixture({ status: 'draft', number: null })],
    );
    expect(view.subscriptions.map((r) => [r.customer, r.used, r.netMinor, r.period, r.status])).toEqual([
      ['Demo Hiring Co', 3, 145_000, 'monthly', 'active'],
      ['Example Retail Group', 3, 395_000, 'yearly', 'overdue'],
      ['Gulf Talent Partners', 5, 145_000, 'monthly', 'active'],
    ]);
    // The example workspace pays nobody, so it is no revenue; a trial is counted, not listed.
    expect(view).toMatchObject({ mrrMinor: 540_000, paying: 2, trials: 1, drafts: 1 });
    expect(view.overdue).toEqual({ count: 1, minor: 400_000 });
  });

  it('leaves out a subscription that has ended, and marks one that will', () => {
    const view = billingOverview(
      book({ companies }),
      [held('Gulf Talent Partners', { endsOn: '2026-12-26' }), held('Example Retail Group', { endsOn: '2026-12-31' })],
      [],
    );
    expect(view.subscriptions.map((r) => [r.customer, r.status])).toEqual([['Example Retail Group', 'ending']]);
    expect(view.ending).toBe(1);
  });

  it('counts a trial through its last UTC day, just after midnight Gulf time', () => {
    const lastDay = { today: '2026-12-31', trialToday: '2026-12-30' };
    expect(billingOverview(book({ companies, ...lastDay }), [], []).trials).toBe(1);
  });

  it('has no figure while nothing is paid for: never AED 0 as if it were observed', () => {
    expect(billingOverview(book(), [], [])).toMatchObject({
      mrrMinor: null,
      paying: null,
      overdue: null,
      drafts: null,
    });
  });
});
