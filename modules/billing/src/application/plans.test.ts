import type { NewPlatformEntry } from '@credalent/audit';
import { describe, expect, it } from 'vitest';
import type { Feature } from '../domain/feature.ts';
import type { Plan, PlanFields } from '../domain/plan.ts';
import { planUseCases, type PlanStore } from './plans.ts';

const fields: PlanFields = {
  audience: 'candidate',
  name: 'Plus for graduates',
  description: 'Plus at a lower price.',
  pricing: 'list',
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

const V1 = '2026-12-01T10:00:00.000Z';
const V2 = '2026-12-01T11:00:00.000Z';

function setup() {
  const plans: Plan[] = [];
  const log: string[] = [];
  const audit: NewPlatformEntry[] = [];
  const store: PlanStore = {
    list: async () => plans.filter((p) => !p.deleted),
    deleted: async () => plans.filter((p) => p.deleted),
    workspacesOn: async () => 2,
    markDeleted: async (id, { at, by, reason }) => {
      log.push('markDeleted');
      const plan = plans.find((p) => p.id === id);
      if (plan) plan.deleted = { at: at.toISOString(), by, reason };
    },
    restore: async (id) => {
      log.push('restore');
      const plan = plans.find((p) => p.id === id);
      if (plan) Object.assign(plan, { status: 'draft', deleted: null });
    },
    master: async () => master,
    insert: async (p) => {
      log.push('insert');
      plans.push({ ...p, isDefault: false, updatedAt: V1 });
    },
    updateDraft: async (p, expected) => {
      const at = plans.findIndex((plan) => plan.id === p.id && plan.status === 'draft' && plan.updatedAt === expected);
      if (at < 0) return false;
      log.push('update');
      plans[at] = { ...p, isDefault: false, updatedAt: V2 };
      return true;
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
    defaultPlan: async () => plans.find((p) => p.isDefault) ?? null,
    lockDefault: async () => {
      log.push('lockDefault');
    },
    markDefault: async (id, isDefault) => {
      log.push(`markDefault ${id} ${isDefault}`);
      const plan = plans.find((p) => p.id === id);
      if (plan) plan.isDefault = isDefault;
    },
    recordPlatform: async (entry) => {
      log.push('audit');
      audit.push(entry);
    },
  };
  const uc = planUseCases({
    inTransaction: (work) => work(store),
    newId: () => 'plan-1',
    now: () => new Date('2026-12-30T08:00:00Z'),
  });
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

  // SAFETY: mutation check: removed the featureProblems call from planProblems -> this test failed (the plan with 'unknown.key' was saved and audited)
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

const draft = async () => {
  const run = setup();
  await run.uc.createPlan({ operatorId: 'op-1', fields });
  run.log.length = 0;
  return run;
};

describe('editing a draft (AIV-P5-077)', () => {
  const edit = (
    over: Partial<PlanFields> = {},
    expectedUpdatedAt = V1,
    reason = 'Finance asked for the new price',
  ) => ({
    operatorId: 'op-2',
    planId: 'plan-1',
    expectedUpdatedAt,
    reason,
    fields: { ...fields, ...over },
  });
  it('writes the draft, then audits only what changed, with the reason, as the last write', async () => {
    const { uc, plans, log, audit } = await draft();
    await uc.editDraftPlan(edit({ price: { amountMinor: 3100, currency: 'AED' }, endsAfterMonths: null }));
    expect(plans[0]).toMatchObject({ status: 'draft', price: { amountMinor: 3100 }, endsAfterMonths: null });
    expect(log).toEqual(['update', 'audit']);
    expect(audit[1]).toEqual({
      actorId: 'op-2',
      action: 'plan.edited',
      subject: { type: 'plan', id: 'plan-1' },
      note: 'Finance asked for the new price',
      before: { planName: fields.name, planCurrency: 'AED', planPriceMinor: 2900, planEndsAfterMonths: 12 },
      after: { planName: fields.name, planCurrency: 'AED', planPriceMinor: 3100, planEndsAfterMonths: null },
    });
  });

  it.each([
    ['a stale version', {}, V2, 'changed'],
    ['no change', {}, V1, 'unchanged'],
    ['another audience', { audience: 'workspace' as const }, V1, 'audience_invalid'],
    ['a field the rules refuse', { name: ' ' }, V1, 'name_required'],
  ])('saves and audits nothing for %s', async (_name, over, version, code) => {
    const { uc, log } = await draft();
    await expect(uc.editDraftPlan(edit(over, version))).rejects.toMatchObject({ code });
    expect(log).toEqual([]);
  });

  it('saves and audits nothing for a plan on sale, one that is gone, or a short reason', async () => {
    const { uc, plans, log } = await draft();
    const changed = { name: 'Plus for alumni' };
    // SAFETY: mutation check: removed the reason check from editDraftPlan -> this test failed (saved)
    await expect(uc.editDraftPlan(edit(changed, V1, ' typo '))).rejects.toMatchObject({ code: 'reason_required' });
    await expect(uc.editDraftPlan({ ...edit(changed), planId: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
    if (plans[0]) plans[0].status = 'on_sale';
    await expect(uc.editDraftPlan(edit(changed))).rejects.toMatchObject({ code: 'changed' });
    expect(log).toEqual([]);
  });
});

describe('a description with a contact detail (AIV-P5-077)', () => {
  // SAFETY: mutation check: recorded the raw description in the audit `before` -> this test failed
  it('can still be edited out of a draft saved earlier, without repeating it in the audit log', async () => {
    const run = await draft();
    const saved = run.plans[0];
    if (saved) saved.description = 'Ask sales@example.com';
    await run.uc.editDraftPlan({
      operatorId: 'op-2',
      planId: 'plan-1',
      expectedUpdatedAt: V1,
      reason: 'Take the address out',
      fields,
    });
    expect(run.audit[1]).toMatchObject({
      before: { planDescription: null },
      after: { planDescription: fields.description },
    });
  });
});

const onSale = (id: string, name: string, isDefault = false): Plan => ({
  ...fields,
  audience: 'workspace',
  name,
  id,
  status: 'on_sale',
  isDefault,
  updatedAt: V1,
});
describe('setDefaultPlan (AIV-P5-042)', () => {
  const reason = 'Starter replaces Team';

  it('moves the mark, clearing the old one first, and audits last with the reason', async () => {
    const { uc, plans, log, audit } = setup();
    plans.push(onSale('a', 'Starter', true), onSale('b', 'Team'));
    await uc.setDefaultPlan({ operatorId: 'op', planId: 'b', isDefault: true, reason });
    expect(plans.map((p) => p.isDefault)).toEqual([false, true]);
    expect(log).toEqual(['lockDefault', 'markDefault a false', 'markDefault b true', 'audit']);
    expect(audit).toEqual([
      {
        actorId: 'op',
        action: 'plan.default_set',
        subject: { type: 'plan', id: 'b' },
        note: reason,
        before: { defaultPlanName: 'Starter' },
        after: { defaultPlanName: 'Team' },
      },
    ]);
  });

  it('removes the mark', async () => {
    const { uc, plans, audit } = setup();
    plans.push(onSale('a', 'Starter', true));
    await uc.setDefaultPlan({ operatorId: 'op', planId: 'a', isDefault: false, reason });
    expect(plans[0]?.isDefault).toBe(false);
    expect(audit[0]).toMatchObject({ action: 'plan.default_cleared', after: { defaultPlanName: null } });
  });

  it.each([
    ['a draft', { status: 'draft' as const }, true, reason, 'default_not_allowed'],
    ['a candidate plan', { audience: 'candidate' as const }, true, reason, 'default_not_allowed'],
    ['the plan already marked', { isDefault: true }, true, reason, 'unchanged'],
    ['a plan that is not marked', {}, false, reason, 'unchanged'],
    ['no reason', {}, true, '  ', 'reason_required'],
  ])('refuses %s and changes nothing', async (_name, change, isDefault, why, code) => {
    const { uc, plans, audit, log } = setup();
    plans.push({ ...onSale('a', 'Starter'), ...change });
    await expect(uc.setDefaultPlan({ operatorId: 'op', planId: 'a', isDefault, reason: why })).rejects.toMatchObject({
      code,
    });
    expect(audit).toEqual([]);
    expect(log.filter((line) => line.startsWith('markDefault'))).toEqual([]);
  });

  it('refuses a plan that does not exist', async () => {
    const { uc } = setup();
    await expect(uc.setDefaultPlan({ operatorId: 'op', planId: 'x', isDefault: true, reason })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('soft delete of a plan (AIV-P2-240)', () => {
  const reason = 'Saved twice by mistake';

  it('hides the plan, keeps it with who, when and why, and audits last', async () => {
    const { uc, log, audit } = await draft();
    expect(await uc.previewDeletePlan('plan-1')).toEqual({ name: fields.name, workspaces: 2, isDefault: false });
    await uc.deletePlan({ operatorId: 'op-2', planId: 'plan-1', reason });
    expect(await uc.list()).toEqual([]);
    expect(await uc.deletedPlans()).toMatchObject([
      { id: 'plan-1', deleted: { at: '2026-12-30T08:00:00.000Z', by: 'op-2', reason } },
    ]);
    expect(log).toEqual(['lockDefault', 'markDeleted', 'audit']);
    expect(audit.at(-1)).toMatchObject({ action: 'plan.deleted', actorId: 'op-2', note: reason });
    for (const call of [
      () => uc.previewDeletePlan('plan-1'),
      () => uc.deletePlan({ operatorId: 'op-2', planId: 'plan-1', reason }),
      () => uc.putOnSale({ operatorId: 'op-2', planId: 'plan-1', reason }),
      () => uc.setDefaultPlan({ operatorId: 'op-2', planId: 'plan-1', isDefault: true, reason }),
    ])
      await expect(call()).rejects.toMatchObject({ code: 'not_found' });
  });

  // SAFETY: mutation check: removed the isDefault refusal from deletePlan -> this test failed (the default was deleted)
  it('refuses the default plan', async () => {
    const { uc, plans, log } = await draft();
    Object.assign(plans[0] ?? {}, { status: 'on_sale', isDefault: true });
    await expect(uc.deletePlan({ operatorId: 'op-2', planId: 'plan-1', reason })).rejects.toMatchObject({
      code: 'is_default',
    });
    expect(log).toEqual(['lockDefault']);
  });

  it('writes nothing without a reason, and restores only a deleted plan', async () => {
    const { uc, log } = await draft();
    await expect(uc.deletePlan({ operatorId: 'op-2', planId: 'plan-1', reason: ' ' })).rejects.toMatchObject({
      code: 'reason_required',
    });
    await expect(uc.restorePlan({ operatorId: 'op-2', planId: 'plan-1', reason })).rejects.toMatchObject({
      code: 'not_deleted',
    });
    expect(log).toEqual([]);
  });

  // SAFETY: mutation check: removed the everOnSale refusal from editDraftPlan -> this test failed (the edit saved)
  it('restores as a draft, and one that was ever on sale is not edited', async () => {
    const { uc, plans, audit } = await draft();
    Object.assign(plans[0] ?? {}, { status: 'on_sale', everOnSale: true });
    await uc.deletePlan({ operatorId: 'op-2', planId: 'plan-1', reason });
    await uc.restorePlan({ operatorId: 'op-3', planId: 'plan-1', reason });
    expect((await uc.list())[0]).toMatchObject({ status: 'draft', deleted: null });
    expect(audit.at(-1)).toMatchObject({ action: 'plan.restored', actorId: 'op-3' });
    await expect(
      uc.editDraftPlan({
        operatorId: 'op-3',
        planId: 'plan-1',
        expectedUpdatedAt: V1,
        fields: { ...fields, name: 'Another name' },
        reason,
      }),
    ).rejects.toMatchObject({ code: 'was_on_sale' });
  });
});
