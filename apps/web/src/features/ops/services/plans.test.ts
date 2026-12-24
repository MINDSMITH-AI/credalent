import { PlanError } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePlanRequest } from '../domain/plans.ts';
import { createPlan, editPlan, putOnSale, setDefaultPlan } from './plans.ts';

// AIV-P5-027: the plans' server actions, called directly. Synthetic opaque ids.
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const PLAN = '0190d4a2-0000-7000-8000-00000000b001';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const createDraftPlan = vi.fn(async (..._args: unknown[]) => PLAN);
const putPlanOnSale = vi.fn(async (..._args: unknown[]) => {});
const changeDraftPlan = vi.fn(async (..._args: unknown[]) => {});
const changeDefaultPlan = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  createDraftPlan: (...args: unknown[]) => createDraftPlan(...args),
  putPlanOnSale: (...args: unknown[]) => putPlanOnSale(...args),
  changeDraftPlan: (...args: unknown[]) => changeDraftPlan(...args),
  changeDefaultPlan: (...args: unknown[]) => changeDefaultPlan(...args),
}));

const request: CreatePlanRequest = {
  audience: 'candidate',
  name: ' Plus for graduates ',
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

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: THEO });
});

describe('createPlan (server action)', () => {
  it('saves the draft with trimmed text and the exact price, and answers its id', async () => {
    expect(await createPlan(request)).toEqual({ ok: true, id: PLAN });
    expect(createDraftPlan).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Plus for graduates', price: { amountMinor: 2900, currency: 'AED' } }),
    );
  });

  it('answers a refusal from the plans as its code, not a thrown message', async () => {
    createDraftPlan.mockRejectedValueOnce(new PlanError('price_invalid'));
    expect(await createPlan(request)).toEqual({ ok: false, error: 'price_invalid' });
  });

  it("answers a refused feature as its code with the feature's key, so the form shows it beside that feature", async () => {
    createDraftPlan.mockRejectedValueOnce(new PlanError('feature_unknown', 'unknown.key'));
    expect(await createPlan({ ...request, features: { 'unknown.key': { kind: 'on' } } })).toEqual({
      ok: false,
      error: 'feature_unknown',
      featureKey: 'unknown.key',
    });
  });

  it("passes a plan's features on as the request carries them: a number, Off, On, or an add-on with its price", async () => {
    const features = {
      'evidence.checks': { kind: 'number' as const, value: 500 },
      'packs.client': { kind: 'off' as const },
      'auth.sso': { kind: 'on' as const },
      'interviews.live': { kind: 'addon' as const, price: { amountMinor: 30_000, currency: 'AED' as const } },
    };
    await createPlan({ ...request, features });
    expect(createDraftPlan).toHaveBeenCalledWith(expect.objectContaining({ features }));
  });

  it('refuses a feature value of an unknown shape before anything is saved', async () => {
    await expect(
      createPlan({ ...request, features: { 'evidence.checks': { kind: 'lots' } } } as never),
    ).rejects.toThrow();
    await expect(
      createPlan({ ...request, features: { 'packs.client': { kind: 'on', extra: 1 } } } as never),
    ).rejects.toThrow();
    expect(createDraftPlan).not.toHaveBeenCalled();
  });

  it('rethrows anything else', async () => {
    createDraftPlan.mockRejectedValueOnce(new Error('db down'));
    await expect(createPlan(request)).rejects.toThrow('db down');
  });

  // SAFETY: mutation check: moved `await platformOperator()` after the parse in createPlan -> this test failed (the 403 became a ZodError)
  it('refuses a non-operator before the request is read or anything is saved', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(createPlan({ ...request, name: 7 as never })).rejects.toThrow('403');
    expect(createDraftPlan).not.toHaveBeenCalled();
  });

  it('refuses a field it does not know, a price outside AED and a price with fractions of a fils', async () => {
    await expect(createPlan({ ...request, operatorId: THEO } as never)).rejects.toThrow();
    await expect(createPlan({ ...request, price: { amountMinor: 100, currency: 'SAR' } } as never)).rejects.toThrow();
    await expect(createPlan({ ...request, price: { amountMinor: 29.5, currency: 'AED' } })).rejects.toThrow();
    expect(createDraftPlan).not.toHaveBeenCalled();
  });
});

describe('putOnSale (server action)', () => {
  it('puts the plan on sale with the trimmed reason', async () => {
    expect(await putOnSale({ planId: PLAN, reason: ' Finance approved AED 29 ' })).toEqual({ ok: true });
    expect(putPlanOnSale).toHaveBeenCalledWith(PLAN, 'Finance approved AED 29');
  });

  it.each(['reason_required', 'not_found', 'not_a_draft'] as const)('answers %s as its code', async (code) => {
    putPlanOnSale.mockRejectedValueOnce(new PlanError(code));
    expect(await putOnSale({ planId: PLAN, reason: 'Finance approved AED 29' })).toEqual({ ok: false, error: code });
  });

  it('answers a missing reason as reason_required, never a thrown validation error', async () => {
    putPlanOnSale.mockRejectedValueOnce(new PlanError('reason_required'));
    expect(await putOnSale({ planId: PLAN, reason: '   ' })).toEqual({ ok: false, error: 'reason_required' });
  });

  it('refuses a non-operator before anything is read or changed', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(putOnSale({ planId: PLAN, reason: 'Finance approved AED 29' })).rejects.toThrow('403');
    expect(putPlanOnSale).not.toHaveBeenCalled();
  });

  it('rethrows anything else', async () => {
    putPlanOnSale.mockRejectedValueOnce(new Error('db down'));
    await expect(putOnSale({ planId: PLAN, reason: 'Finance approved AED 29' })).rejects.toThrow('db down');
  });
});

describe('editPlan (server action, AIV-P5-077)', () => {
  const edit = {
    planId: PLAN,
    expectedUpdatedAt: '2026-12-01T10:00:00.000Z',
    fields: request,
    reason: ' Finance asked for it ',
  };

  it('passes the version, fields and trimmed reason on', async () => {
    expect(await editPlan(edit)).toEqual({ ok: true });
    expect(changeDraftPlan).toHaveBeenCalledWith(
      expect.objectContaining({ planId: PLAN, reason: 'Finance asked for it' }),
    );
  });

  it('answers a currency other than AED as its own code, and saves nothing', async () => {
    const sar = { ...edit, fields: { ...request, price: { amountMinor: 100, currency: 'SAR' } } };
    expect(await editPlan(sar as never)).toEqual({ ok: false, error: 'currency_invalid' });
    await expect(editPlan({ ...edit, operatorId: THEO } as never)).rejects.toThrow();
    expect(changeDraftPlan).not.toHaveBeenCalled();
  });

  it('answers a refusal as its code', async () => {
    changeDraftPlan.mockRejectedValueOnce(new PlanError('changed'));
    expect(await editPlan(edit)).toEqual({ ok: false, error: 'changed' });
  });

  // SAFETY: mutation check: removed `await platformOperator()` from editPlan -> this test failed (the change was saved)
  it('refuses a non-operator before anything is read or saved', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(editPlan(edit)).rejects.toThrow('403');
    expect(changeDraftPlan).not.toHaveBeenCalled();
  });
});

describe('setDefaultPlan (server action, AIV-P5-042)', () => {
  const marking = { planId: PLAN, isDefault: true, reason: 'Starter replaces Team' };

  it('marks the plan with the reason', async () => {
    expect(await setDefaultPlan(marking)).toEqual({ ok: true });
    expect(changeDefaultPlan).toHaveBeenCalledWith(PLAN, true, 'Starter replaces Team');
  });

  // SAFETY: mutation check: removed `await platformOperator()` from setDefaultPlan -> this test failed (resolved)
  it('refuses a workspace admin who is not an operator, and changes nothing', async () => {
    operator.mockRejectedValueOnce(new Error('403'));
    await expect(setDefaultPlan(marking)).rejects.toThrow('403');
    expect(changeDefaultPlan).not.toHaveBeenCalled();
  });

  it('answers a refusal as its code', async () => {
    changeDefaultPlan.mockRejectedValueOnce(new PlanError('default_not_allowed'));
    expect(await setDefaultPlan(marking)).toEqual({ ok: false, error: 'default_not_allowed' });
  });
});
