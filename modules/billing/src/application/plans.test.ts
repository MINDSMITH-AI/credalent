import type { NewPlatformEntry } from '@credalent/audit';
import { describe, expect, it } from 'vitest';
import type { Feature } from '../domain/feature.ts';
import type { Plan, PlanFields } from '../domain/plan.ts';
import { planUseCases, type PlanStore } from './plans.ts';

const fields: PlanFields = {
  audience: 'candidate',
  name: 'Plus for graduates',
  description: 'Plus at a lower price.',
  price: { amountMinor: 2900, currency: 'AED' },
  yearlyPrice: null,
  period: 'monthly',
  vat: 'included',
  trialDays: null,
  membersIncluded: null,
  liveJobs: null,
  extraMember: null,
  eligibility: 'verified_university_email',
  endsAfterMonths: 12,
  onSaleFrom: null,
  visibility: 'public',
  features: {},
};
const master: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  { key: 'evidence.checks', label: 'Evidence checks', group: 'evidence', type: 'monthly_quota', routes: ['/jobs'] },
  {
    key: 'interviews.live',
    label: 'Live interview assistant',
    group: 'interviews',
    type: 'on_off_addon',
    routes: ['/live'],
  },
];

function setup() {
  const plans: Plan[] = [];
  const log: string[] = [];
  const audit: NewPlatformEntry[] = [];
  const store: PlanStore = {
    list: async () => plans,
    master: async () => master,
    insert: async (p) => {
      log.push('insert');
      plans.push(p);
    },
    find: async (id) => {
      const found = plans.find((p) => p.id === id);
      return found ? { ...found } : null; // a copy, as the database gives
    },
    markOnSale: async (id) => {
      log.push('markOnSale');
      const plan = plans.find((p) => p.id === id);
      if (plan) plan.status = 'on_sale';
    },
    recordPlatform: async (entry) => {
      log.push('audit');
      audit.push(entry);
    },
  };
  const uc = planUseCases({ inTransaction: (work) => work(store), newId: () => 'plan-1' });
  return { uc, plans, log, audit };
}

describe('plans', () => {
  it('saves a draft nobody can buy, audits it last with the operator and the exact price', async () => {
    const { uc, plans, log, audit } = setup();
    expect(await uc.createPlan({ operatorId: 'op-1', fields })).toBe('plan-1');
    expect(plans[0]).toMatchObject({ status: 'draft', price: { amountMinor: 2900, currency: 'AED' } });
    expect(log).toEqual(['insert', 'audit']);
    expect(audit[0]).toMatchObject({
      actorId: 'op-1',
      action: 'plan.created',
      subject: { type: 'plan', id: 'plan-1' },
      after: { planPriceMinor: 2900, planCurrency: 'AED', planStatus: 'draft' },
    });
  });

  const workspaceFields: PlanFields = {
    ...fields,
    audience: 'workspace',
    price: { amountMinor: 145_000, currency: 'AED' },
    vat: 'excluded',
    trialDays: 0,
    membersIncluded: 10,
    liveJobs: 5,
    eligibility: null,
    endsAfterMonths: null,
    features: {
      'evidence.checks': { kind: 'number', value: 500 },
      'interviews.live': { kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } },
    },
  };

  it("saves a workspace plan's features with it and audits every value, the plan's own Members first", async () => {
    const { uc, plans, audit } = setup();
    await uc.createPlan({ operatorId: 'op-1', fields: workspaceFields });
    expect(plans[0]?.features).toEqual(workspaceFields.features);
    expect(audit[0]?.after?.planFeatures).toBe(
      'core.members=10, core.jobs=5, evidence.checks=500, interviews.live=addon 30000 AED',
    );
  });

  // SAFETY: mutation check: removed the checkFeatures call from checkPlan -> this test failed (the plan with 'unknown.key' was saved and audited)
  it('saves and audits nothing for a feature that is not in the master', async () => {
    const { uc, log } = setup();
    const features = { ...workspaceFields.features, 'unknown.key': { kind: 'on' as const } };
    await expect(uc.createPlan({ operatorId: 'op-1', fields: { ...workspaceFields, features } })).rejects.toMatchObject(
      {
        code: 'feature_unknown',
        featureKey: 'unknown.key',
      },
    );
    expect(log).toEqual([]);
  });

  it('saves and audits nothing for an invalid plan', async () => {
    const { uc, log } = setup();
    await expect(uc.createPlan({ operatorId: 'op-1', fields: { ...fields, name: ' ' } })).rejects.toMatchObject({
      code: 'name_required',
    });
    expect(log).toEqual([]);
  });

  // SAFETY: mutation check: removed the reason length check from putOnSale -> this test failed (resolved, plan on sale)
  it('puts nothing on sale without a reason', async () => {
    const { uc, plans, log } = setup();
    await uc.createPlan({ operatorId: 'op-1', fields });
    log.length = 0;
    await expect(uc.putOnSale({ operatorId: 'op-1', planId: 'plan-1', reason: ' short ' })).rejects.toMatchObject({
      code: 'reason_required',
    });
    expect(plans[0]?.status).toBe('draft');
    expect(log).toEqual([]);
  });

  it('puts a draft on sale with the reason, audited last with before and after', async () => {
    const { uc, plans, log, audit } = setup();
    await uc.createPlan({ operatorId: 'op-1', fields });
    log.length = 0;
    await uc.putOnSale({ operatorId: 'op-2', planId: 'plan-1', reason: 'Finance approved the price' });
    expect(plans[0]?.status).toBe('on_sale');
    expect(log).toEqual(['markOnSale', 'audit']);
    expect(audit[1]).toMatchObject({
      actorId: 'op-2',
      action: 'plan.put_on_sale',
      note: 'Finance approved the price',
      before: { planStatus: 'draft' },
      after: { planStatus: 'on_sale' },
    });
  });

  it('refuses a plan that is gone or already on sale', async () => {
    const { uc } = setup();
    await expect(
      uc.putOnSale({ operatorId: 'op-1', planId: 'nope', reason: 'Finance approved it' }),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
    await uc.createPlan({ operatorId: 'op-1', fields });
    await uc.putOnSale({ operatorId: 'op-1', planId: 'plan-1', reason: 'Finance approved it' });
    await expect(
      uc.putOnSale({ operatorId: 'op-1', planId: 'plan-1', reason: 'Finance approved it' }),
    ).rejects.toMatchObject({
      code: 'not_a_draft',
    });
  });
});
