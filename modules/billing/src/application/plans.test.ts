import type { NewPlatformEntry } from '@credalent/audit';
import { describe, expect, it } from 'vitest';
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
};

function setup() {
  const plans: Plan[] = [];
  const log: string[] = [];
  const audit: NewPlatformEntry[] = [];
  const store: PlanStore = {
    list: async () => plans,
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
