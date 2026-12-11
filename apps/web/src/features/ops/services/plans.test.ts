import { PlanError } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePlanRequest } from '../domain/plans.ts';
import { createPlan, putOnSale } from './plans.ts';

// AIV-P5-027: the plans' server actions, called directly. Synthetic opaque ids.
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const PLAN = '0190d4a2-0000-7000-8000-00000000b001';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const createDraftPlan = vi.fn(async (..._args: unknown[]) => PLAN);
const putPlanOnSale = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  createDraftPlan: (...args: unknown[]) => createDraftPlan(...args),
  putPlanOnSale: (...args: unknown[]) => putPlanOnSale(...args),
}));

const request: CreatePlanRequest = {
  audience: 'candidate',
  name: ' Plus for graduates ',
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
