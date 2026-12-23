import { describe, expect, it } from 'vitest';
import {
  checkCandidateForm,
  checkWorkspaceForm,
  complimentaryRequestSchema,
  createWorkspaceRequestSchema,
  emptyForm,
  featureRows,
  firstDraft,
  idEnding,
  membersOf,
  periodsOf,
  sellablePlans,
  type Plan,
  type SubscriptionFormValues,
} from './subscriptions.ts';

// AIV-P5-028: the create form's rules, with synthetic ids only.
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a1';
const PLAN = '0190d4a2-0000-7000-8000-0000000000d1';
const SARA = '0190d4a2-0000-7000-8000-0000000000b1';
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const plan = (over: Partial<Plan> = {}): Plan => ({
  id: PLAN,
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {},
  status: 'on_sale',
  isDefault: false,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const form = (over: Partial<SubscriptionFormValues> = {}): SubscriptionFormValues => ({
  ...emptyForm([plan()], '2026-11-29'),
  workspace: { id: WORKSPACE, name: 'Sample Logistics LLC' },
  startsOn: '2026-12-01',
  ...over,
});

const candidate = (over: Partial<SubscriptionFormValues> = {}) =>
  form({
    kind: 'candidate',
    accountId: SARA,
    endsOn: '2027-02-28',
    reason: 'University partnership: graduate cohort, 2026',
    ...over,
  });

describe('the workspace form', () => {
  it('starts on the first plan on sale, with its included members, from today', () => {
    expect(emptyForm([plan({ status: 'draft' }), plan({ id: 'x', name: 'Business' })], '2026-11-29')).toMatchObject({
      planId: 'x',
      members: '10',
      startsOn: '2026-11-29',
      kind: 'workspace',
    });
  });

  it('offers workspace plans that are on sale, private ones too', () => {
    const all = [
      plan(),
      plan({ id: 'b', status: 'draft' }),
      plan({ id: 'c', audience: 'candidate' }),
      plan({ id: 'd', visibility: 'private' }),
    ];
    expect(sellablePlans(all).map((p) => p.id)).toEqual([PLAN, 'd']);
  });

  it('offers only the periods the plan is sold for', () => {
    expect(periodsOf(plan())).toEqual(['monthly']);
    expect(periodsOf(plan({ period: 'yearly' }))).toEqual(['yearly']);
    expect(periodsOf(plan({ period: 'monthly_and_yearly' }))).toEqual(['monthly', 'yearly']);
    expect(periodsOf(undefined)).toEqual([]);
  });

  it('turns what was typed into the request: the choice only, never an amount', () => {
    const overrides = {
      'core.members': { value: ' 14 ', endsOn: '2027-03-31' },
      'packs.client': { value: 'on', endsOn: '2027-03-01' },
    };
    const reason = 'Pilot agreement';
    expect(checkWorkspaceForm(form({ members: ' 12 ', addOns: ['interviews.live'], overrides, reason }))).toEqual({
      request: {
        workspaceId: WORKSPACE,
        planId: PLAN,
        members: 12,
        period: 'monthly',
        startsOn: '2026-12-01',
        payment: 'invoice',
        addOns: ['interviews.live'],
        overrides: [
          { featureKey: 'core.members', value: { kind: 'number', value: 14 }, endsOn: '2027-03-31' },
          { featureKey: 'packs.client', value: { kind: 'on' }, endsOn: '2027-03-01' },
        ],
        reason,
      },
    });
  });

  it.each([
    ['no workspace chosen', { workspace: null }, { workspace: 'workspace_invalid' }],
    ['no plan', { planId: '' }, { plan: 'plan_invalid' }],
    ['no members', { members: '' }, { members: 'members_invalid' }],
    ['members that are not a number', { members: 'ten' }, { members: 'members_invalid' }],
    ['no members at all', { members: '0' }, { members: 'members_invalid' }],
    ['a start day that is not a day', { startsOn: '1 Dec' }, { startsOn: 'starts_on_invalid' }],
    ['no reason', {}, { reason: 'reason_required' }],
    [
      'an agreed change without its day',
      { overrides: { 'packs.client': { value: 'on', endsOn: '' } } },
      { 'override:packs.client': 'override_ends_on_required' },
    ],
    [
      'an agreed value that is not a number',
      { overrides: { 'core.jobs': { value: 'ten', endsOn: '2027-03-31' } } },
      { 'override:core.jobs': 'override_value_invalid' },
    ],
  ])('refuses %s, beside its field', (_name, over, errors) => {
    expect(checkWorkspaceForm(form(over))).toEqual({ errors });
  });
});

describe('What they get', () => {
  it('takes number or switch from the master’s type, so a quota the plan holds no value for is still a number', () => {
    const feature = { key: 'intake.cvs', label: 'CVs read', group: 'intake', type: 'monthly_quota' } as const;
    const [row] = featureRows([{ ...feature, routes: ['/jobs'] }], plan());
    expect(row).toMatchObject({ numeric: true, gives: { kind: 'unset' } });
    expect(row && firstDraft(row)).toEqual({ value: '', endsOn: '' });
  });
});

describe('What they get, without a limit', () => {
  it('reads Any members and Unlimited live jobs, and a number can still be agreed for them', () => {
    const master = ['core.members', 'core.jobs'].map((key) => ({
      key,
      label: key,
      group: 'core' as const,
      type: 'limit' as const,
      routes: ['/jobs'],
    }));
    const rows = featureRows(master, plan({ membersIncluded: 'unlimited', liveJobs: 'unlimited', extraMember: null }));
    expect(rows.map((row) => [row.numeric, row.gives.kind])).toEqual([
      [true, 'any'],
      [true, 'unlimited'],
    ]);
    expect(rows.map((row) => firstDraft(row).value)).toEqual(['', '']);
    const overrides = { 'core.jobs': { value: '20', endsOn: '2027-03-31' } };
    expect(checkWorkspaceForm(form({ overrides, reason: 'Pilot agreement' }))).toMatchObject({
      request: { overrides: [{ featureKey: 'core.jobs', value: { kind: 'number', value: 20 } }] },
    });
  });
});

describe('the candidate form', () => {
  it('accepts an account id, an end date after today and a reason', () => {
    expect(checkCandidateForm(candidate(), '2026-11-29')).toEqual({
      request: { accountId: SARA, endsOn: '2027-02-28', reason: 'University partnership: graduate cohort, 2026' },
    });
  });

  it('asks for an end date and a reason, each beside its field', () => {
    expect(checkCandidateForm(candidate({ endsOn: '' }), '2026-11-29')).toEqual({
      errors: { endsOn: 'ends_on_required' },
    });
    expect(checkCandidateForm(candidate({ reason: ' ' }), '2026-11-29')).toEqual({
      errors: { reason: 'reason_required' },
    });
    // Both missing: both are named at once.
    expect(checkCandidateForm(candidate({ endsOn: '', reason: '' }), '2026-11-29')).toEqual({
      errors: { endsOn: 'ends_on_required', reason: 'reason_required' },
    });
  });

  it('refuses an email or a phone number in the reason, beside the reason', () => {
    expect(checkCandidateForm(candidate({ reason: 'Partnership with sara@example.com cohort' }), '2026-11-29')).toEqual(
      {
        errors: { reason: 'reason_has_contact' },
      },
    );
  });

  it('refuses an email where an account id belongs', () => {
    expect(checkCandidateForm(candidate({ accountId: 'candidate.4471@example.com' }), '2026-11-29')).toEqual({
      errors: { accountId: 'account_invalid' },
    });
  });

  it('names an account by the last four characters of its id only', () => {
    expect(idEnding(SARA)).toBe('00b1');
  });
});

describe('the requests', () => {
  const create = {
    workspaceId: WORKSPACE,
    planId: PLAN,
    members: 10,
    period: 'monthly',
    startsOn: '2026-12-01',
    payment: 'invoice',
    addOns: [],
    overrides: [],
    reason: 'Pilot agreement',
    requestKey: SARA,
  };

  it('refuse a field they do not know: an amount cannot ride along', () => {
    expect(createWorkspaceRequestSchema.safeParse(create).success).toBe(true);
    expect(createWorkspaceRequestSchema.safeParse({ ...create, total: aed(100) }).success).toBe(false);
    expect(createWorkspaceRequestSchema.safeParse({ ...create, payment: 'card' }).success).toBe(false);
    expect(
      complimentaryRequestSchema.safeParse({ accountId: SARA, endsOn: '2027-02-28', reason: 'x', extra: 1 }).success,
    ).toBe(false);
  });
});

describe('plans without a price or a member limit (AIV-P5-076)', () => {
  it('does not offer a free trial or a plan by agreement', () => {
    const all = [
      plan(),
      plan({ id: 'f', pricing: 'free_trial', price: null, period: null }),
      plan({ id: 'g', pricing: 'by_agreement', price: null, period: 'yearly' }),
    ];
    expect(sellablePlans(all).map((p) => p.id)).toEqual([PLAN]);
  });

  it('suggests the included members, and none without a limit or a plan', () => {
    expect(membersOf(plan())).toBe('10');
    expect(membersOf(plan({ membersIncluded: 'unlimited' }))).toBe('');
    expect(membersOf(undefined)).toBe('');
  });
});
