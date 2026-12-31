import type { Entitlement, FeatureKey } from '@credalent/billing';
import { describe, expect, it } from 'vitest';
import { nextMonth, planUsageView } from './planUsage.ts';

// AIV-P5-080: the plan page's view model, per state. Synthetic ids.
const at = { workspaceId: '0190d4a2-0000-7000-8000-0000000000a1', restartsAt: new Date('2026-11-30T20:00:00Z') };
const view = (
  held: Partial<Record<FeatureKey, Entitlement>>,
  used: Partial<Record<FeatureKey, number>> = { 'core.members': 5, 'core.jobs': 3, 'evidence.checks': 480 },
  name: string | null = 'Team',
) =>
  planUsageView(
    {
      name,
      subscribed: true,
      features: Object.entries(held).map(([key, entitlement]) => ({ key, label: `L ${key}`, entitlement })),
      used,
    },
    at,
  );
const limit = (value: number | 'unlimited'): Entitlement => ({ kind: 'limit', value, source: 'plan' });
const quota = (value: number, sold = false): Entitlement => ({
  kind: 'quota',
  value,
  source: 'plan',
  ...(sold && { overage: { amountMinor: 500, currency: 'AED' } }),
});
const checks = (v: ReturnType<typeof view>) => v.rows.find((r) => r.id === 'checks');

describe('the usage rows', () => {
  it('within limits: used of the limit, unlimited jobs still counted, CVs read never 0', () => {
    expect(
      view({
        'core.members': limit(10),
        'core.jobs': limit('unlimited'),
        'evidence.checks': quota(500),
        'intake.cvs': quota(200),
      }).rows,
    ).toEqual([
      { id: 'members', used: 5, limit: 10, state: 'within' },
      { id: 'jobs', used: 3, limit: null, state: 'unlimited' },
      { id: 'checks', used: 480, limit: 500, state: 'near' },
      { id: 'cvs', used: null, limit: null, state: 'unavailable' },
    ]);
  });

  it.each([
    [449, 'within'],
    [450, 'near'],
    [499, 'near'],
    [500, 'up'],
    [501, 'up'],
  ])('%i of 500 checks is "%s"', (used, state) => {
    expect(checks(view({ 'evidence.checks': quota(500) }, { 'evidence.checks': used }))?.state).toBe(state);
  });

  it('a quota whose plan sells more is never "used up", and its price goes no further', () => {
    const sold = view({ 'evidence.checks': quota(500, true) }, { 'evidence.checks': 512 });
    expect(checks(sold)).toEqual({ id: 'checks', used: 512, limit: 500, state: 'over' });
    expect(JSON.stringify(sold)).not.toMatch(/AED|amountMinor/);
  });

  it('a limit of 0 is used up from the start', () => {
    expect(view({ 'core.jobs': limit(0) }, { 'core.jobs': 0 }).rows[1]).toMatchObject({ limit: 0, state: 'up' });
  });
});

describe('what it includes', () => {
  it('lists what the plan gives with its number, and nothing that is off or 0', () => {
    expect(
      view({
        'core.members': limit(10),
        'evidence.checks': quota(500),
        'intake.cvs': quota(0),
        'brand.workspace': { kind: 'on', source: 'add-on' },
        'packs.client': { kind: 'off', source: 'plan' },
      }).includes,
    ).toEqual([
      { key: 'core.members', label: 'L core.members', limit: 10, monthly: false },
      { key: 'evidence.checks', label: 'L evidence.checks', limit: 500, monthly: true },
      { key: 'brand.workspace', label: 'L brand.workspace', limit: null, monthly: false },
    ]);
  });

  it('keeps a quota of 0 whose plan sells the checks: the workspace has the feature', () => {
    const sold = view({ 'evidence.checks': quota(0, true) }, { 'evidence.checks': 0 });
    expect(sold.includes).toEqual([{ key: 'evidence.checks', label: 'L evidence.checks', limit: 0, monthly: true }]);
    expect(checks(sold)?.state).toBe('over');
  });

  it('with no plan marked as default, every feature is included with no limit', () => {
    const on: Entitlement = { kind: 'on', source: 'no-default' };
    const open = view(
      { 'core.members': on, 'core.jobs': on, 'evidence.checks': on, 'intake.cvs': on, 'packs.client': on },
      undefined,
      null,
    );
    expect(open.name).toBeNull();
    expect(open.includes.map((i) => i.limit)).toEqual(['unlimited', 'unlimited', 'unlimited', 'unlimited', null]);
    expect(open.rows.map((r) => r.state)).toEqual(['unlimited', 'unlimited', 'unlimited', 'unavailable']);
  });
});

describe('Scenario: The plan promises only what can be used (F67)', () => {
  it('marks a feature whose integration is not set up here, and only that one', () => {
    const on: Entitlement = { kind: 'on', source: 'plan' };
    const features = (['intake.outlook', 'brand.workspace'] as const).map((key) => ({
      key,
      label: `L ${key}`,
      entitlement: on,
    }));
    const { includes } = planUsageView(
      { name: 'Team', subscribed: true, features, used: {} },
      { ...at, notSetUp: ['intake.outlook'] },
    );
    expect(includes.map((i) => [i.key, i.notSetUp ?? false])).toEqual([
      ['intake.outlook', true],
      ['brand.workspace', false],
    ]);
  });
});

describe('when the month’s counts start again', () => {
  it.each([
    // Already December in the Gulf, still November in UTC.
    ['2026-11-30T20:30:00Z', 'Asia/Dubai', '2027-01-01'],
    ['2026-11-30T20:30:00Z', 'UTC', '2026-12-01'],
    ['2026-12-15T09:00:00Z', 'Asia/Dubai', '2027-01-01'],
  ])('%s in %s: %s', (now, zone, day) => {
    expect(nextMonth(new Date(now), zone)).toBe(day);
  });
});
