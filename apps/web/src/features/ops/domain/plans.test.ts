import { describe, expect, it } from 'vitest';
import {
  checkForm,
  emptyForm,
  featureCell,
  fieldsOf,
  fieldOf,
  includedFeatureCount,
  parseAed,
  type Feature,
  type Plan,
  type PlanFormValues,
  formValuesOf,
} from './plans.ts';

// AIV-P5-027: the create form's pure rules. Synthetic plans only.
const master: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  { key: 'core.jobs', label: 'Live jobs', group: 'core', type: 'limit', routes: ['/jobs'] },
  { key: 'evidence.checks', label: 'Evidence checks', group: 'evidence', type: 'monthly_quota', routes: ['/jobs'] },
  {
    key: 'interviews.live',
    label: 'Live interview assistant',
    group: 'interviews',
    type: 'on_off_addon',
    routes: ['/live'],
  },
  { key: 'packs.client', label: 'Client shortlist page', group: 'branding', type: 'on_off', routes: ['/packs'] },
];
const graduates: PlanFormValues = {
  ...emptyForm('candidate', master),
  name: 'Plus for graduates',
  description: 'Plus at a lower price for your first year after graduating.',
  pricing: 'list',
  price: '29',
};
const starter: PlanFormValues = {
  ...emptyForm('workspace', master),
  name: 'Starter',
  description: 'For agencies with one or two recruiters.',
  pricing: 'list',
  price: '750',
  trial: '14',
  members: '3',
  liveJobs: '5',
  extraMember: '120',
  features: { 'evidence.checks': '200', 'interviews.live': 'off', 'packs.client': 'off' },
};

const bad = (features: Record<string, string>, addonPrices: Record<string, string> = {}) => {
  const checked = checkForm({ ...starter, features: { ...starter.features, ...features }, addonPrices }, master);
  return 'errors' in checked ? checked.errors : null;
};

describe('amounts in AED', () => {
  it.each([
    ['750', 75_000],
    ['1,450', 145_000],
    ['29.5', 2950],
    ['29.50', 2950],
    ['0', 0],
  ])('reads %s as %i fils', (text, minor) => {
    expect(parseAed(text)).toBe(minor);
  });

  it.each(['', 'abc', '-5', '29.999', '1.2.3', 'AED 29', '12345678'])('refuses %j', (text) => {
    expect(parseAed(text)).toBeNull();
  });
});

describe('the form as the server takes it', () => {
  it('stores AED 29 as 2900 minor units, VAT included, with the candidate fields only', () => {
    expect(fieldsOf(graduates, master)).toMatchObject({
      audience: 'candidate',
      price: { amountMinor: 2900, currency: 'AED' },
      vat: 'included',
      endsAfterMonths: 12,
      trialDays: null,
      membersIncluded: null,
      extraMember: null,
    });
  });

  it('keeps the workspace limits and an optional extra member, and no candidate field', () => {
    expect(fieldsOf(starter, master)).toMatchObject({
      price: { amountMinor: 75_000, currency: 'AED' },
      trialDays: 14,
      membersIncluded: 3,
      liveJobs: 5,
      extraMember: { amountMinor: 12_000, currency: 'AED' },
      eligibility: null,
      endsAfterMonths: null,
    });
    expect(fieldsOf({ ...starter, extraMember: '' }, master).extraMember).toBeNull();
  });

  it('accepts a valid plan with the same rules as the server', () => {
    expect('fields' in checkForm(graduates, master)).toBe(true);
    expect('fields' in checkForm(starter, master)).toBe(true);
  });

  it.each([
    ['no name', { name: ' ' }, 'name', 'name_required'],
    ['a price that is not an amount', { price: '29 dirhams' }, 'price', 'price_invalid'],
    ['no members', { members: '' }, 'members', 'members_invalid'],
    ['members that are not a number', { members: 'ten' }, 'members', 'members_invalid'],
    ['an extra member that is not an amount', { extraMember: 'cheap' }, 'extraMember', 'extraMember_invalid'],
    [
      'both periods and no yearly price',
      { period: 'monthly_and_yearly' as const },
      'yearlyPrice',
      'yearlyPrice_invalid',
    ],
  ])('shows %s beside its field', (_name, change, field, code) => {
    const checked = checkForm({ ...starter, ...change }, master);
    expect('errors' in checked && checked.errors).toEqual({ [field]: code });
  });

  it('refuses a candidate plan with an impossible date', () => {
    const checked = checkForm({ ...graduates, onSaleFrom: '2026-13-40' }, master);
    expect('errors' in checked && checked.errors).toEqual({ onSaleFrom: 'onSaleFrom_invalid' });
  });

  it('sends each feature by its master type, and none for a candidate plan', () => {
    expect(fieldsOf(starter, master).features).toEqual({
      'evidence.checks': { kind: 'number', value: 200 },
      'interviews.live': { kind: 'off' },
      'packs.client': { kind: 'off' },
    });
    expect(
      fieldsOf(
        {
          ...starter,
          features: { ...starter.features, 'interviews.live': 'addon' },
          addonPrices: { 'interviews.live': '300' },
        },
        master,
      ).features['interviews.live'],
    ).toEqual({ kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } });
    expect(fieldsOf(graduates, master).features).toEqual({});
  });

  it('puts a refusal of a feature beside that feature, by key', () => {
    expect(bad({ 'evidence.checks': '' })).toEqual({ features: { 'evidence.checks': 'feature_not_a_number' } });
    expect(bad({ 'evidence.checks': '-1' })).toEqual({ features: { 'evidence.checks': 'feature_negative' } });
    expect(bad({ 'interviews.live': 'addon' })).toEqual({ features: { 'interviews.live': 'feature_addon_price' } });
  });

  it('reads a plan\'s Members and Live jobs from the plan row and the rest as stored, "Not set" when never set', () => {
    const plan = {
      membersIncluded: 10,
      liveJobs: null,
      features: {
        'evidence.checks': { kind: 'number', value: 500 },
        'packs.client': { kind: 'off' },
        'interviews.live': { kind: 'addon', price: { amountMinor: 1, currency: 'AED' } },
      },
    } as unknown as Plan;
    const cell = (key: string) => featureCell(plan, master.find((f) => f.key === key) as Feature);
    expect(cell('core.members')).toEqual({ kind: 'number', value: 10 });
    expect(cell('core.jobs')).toEqual({ kind: 'not_set' });
    // Evidence checks say what happens above the quota: null, new ones wait (AIV-P5-081).
    expect(cell('evidence.checks')).toEqual({ kind: 'number', value: 500, overage: null });
    expect(cell('packs.client')).toEqual({ kind: 'not_included' });
    expect(cell('interviews.live')).toEqual({ kind: 'addon' });
    expect(featureCell({ ...plan, features: {} }, master[4] as Feature)).toEqual({ kind: 'not_set' });
  });

  it('counts the features a plan includes outright: On, or a limit above 0; an add-on or Off is not', () => {
    expect(
      includedFeatureCount({
        features: {
          a: { kind: 'on' },
          b: { kind: 'number', value: 5 },
          c: { kind: 'number', value: 0 },
          d: { kind: 'off' },
          e: { kind: 'addon', price: { amountMinor: 1, currency: 'AED' } },
        },
      }),
    ).toBe(2);
  });

  it('names the field of a refusal, and none for one about the whole change', () => {
    expect(fieldOf('price_invalid')).toBe('price');
    // The edit form's reason has its own field.
    expect(fieldOf('reason_required')).toBe('reason');
    expect(fieldOf('not_a_draft')).toBeNull();
  });
});

describe('a saved draft as the form (AIV-P5-077)', () => {
  it('reads back as the same plan, unlimited limits and an unusual end included', () => {
    const quota: Feature[] = [
      { key: 'evidence.checks', label: 'Evidence checks', group: 'evidence', type: 'monthly_quota', routes: ['/jobs'] },
    ];
    const agreed = checkForm(
      {
        ...emptyForm('workspace', quota),
        name: 'Enterprise',
        description: 'Large employers with their own terms.',
        pricing: 'by_agreement',
        members: 'unlimited',
        liveJobs: 'unlimited',
        features: { 'evidence.checks': '5000' },
      },
      quota,
    );
    const student = checkForm(
      {
        ...emptyForm('candidate', quota),
        name: 'Plus for graduates',
        description: 'Plus at a lower price.',
        price: '29.50',
        endsAfter: '6',
      },
      quota,
    );
    for (const checked of [agreed, student]) {
      if ('errors' in checked) throw new Error(JSON.stringify(checked.errors));
      const saved = {
        ...checked.fields,
        id: 'p',
        status: 'draft' as const,
        isDefault: false,
        updatedAt: '2026-12-01T00:00:00.000Z',
      };
      const again = checkForm(formValuesOf(saved, quota), quota);
      expect(again).toEqual(checked);
    }
  });
});
