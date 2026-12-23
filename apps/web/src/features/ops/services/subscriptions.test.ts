import { SubscriptionError } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceRequest } from '../domain/subscriptions.ts';
import { createSubscription, grantComplimentary, previewSubscription } from './subscriptions.ts';

// AIV-P5-028: the subscriptions' server actions, called directly. Synthetic opaque ids.
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a1';
const PLAN = '0190d4a2-0000-7000-8000-0000000000d1';
const SARA = '0190d4a2-0000-7000-8000-0000000000b1';
const KEY = '0190d4a2-0000-7000-8000-0000000000c1';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const preview = vi.fn(async (..._args: unknown[]) => ({ total: { amountMinor: 152_250, currency: 'AED' } }));
const start = vi.fn(async (..._args: unknown[]) => ({ id: 'sub-1' }));
const give = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  previewWorkspaceSubscription: (...args: unknown[]) => preview(...args),
  startWorkspaceSubscription: (...args: unknown[]) => start(...args),
  giveComplimentaryPlus: (...args: unknown[]) => give(...args),
}));

const choice: WorkspaceRequest = {
  workspaceId: WORKSPACE,
  planId: PLAN,
  members: 10,
  period: 'monthly',
  startsOn: '2026-12-01',
  payment: 'invoice',
  addOns: [],
  overrides: [],
  reason: 'Pilot agreement',
};

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: THEO });
});

describe('previewSubscription (server action)', () => {
  it('asks the server to compute the first invoice from the choice', async () => {
    expect(await previewSubscription(choice)).toMatchObject({ ok: true, value: { total: { amountMinor: 152_250 } } });
    expect(preview).toHaveBeenCalledWith(choice);
  });

  it('answers a refusal as its code, not a thrown message', async () => {
    preview.mockRejectedValueOnce(new SubscriptionError('vat_missing'));
    expect(await previewSubscription(choice)).toEqual({ ok: false, error: 'vat_missing' });
  });
});

describe('createSubscription (server action)', () => {
  it('starts it with the key of the form and the choice, never an amount', async () => {
    expect(await createSubscription({ ...choice, requestKey: KEY })).toEqual({ ok: true, value: { id: 'sub-1' } });
    expect(start).toHaveBeenCalledWith(KEY, choice);
  });

  it('refuses a request that carries an amount, before anything is created', async () => {
    await expect(
      createSubscription({ ...choice, requestKey: KEY, total: { amountMinor: 100, currency: 'AED' } } as never),
    ).rejects.toThrow();
    expect(start).not.toHaveBeenCalled();
  });

  it.each(['workspace_has_subscription', 'plan_not_on_sale', 'starts_on_invalid'] as const)(
    'answers %s as its code',
    async (code) => {
      start.mockRejectedValueOnce(new SubscriptionError(code));
      expect(await createSubscription({ ...choice, requestKey: KEY })).toEqual({ ok: false, error: code });
    },
  );

  it('refuses an override with an amount or an unknown value before anything is created', async () => {
    const overrides = [{ featureKey: 'packs.client', value: { kind: 'on', price: 1 }, endsOn: '2027-03-01' }];
    await expect(createSubscription({ ...choice, overrides, requestKey: KEY } as never)).rejects.toThrow();
    expect(start).not.toHaveBeenCalled();
  });

  it('answers a refusal about one feature with its key', async () => {
    start.mockRejectedValueOnce(new SubscriptionError('override_ends_on_invalid', 'packs.client'));
    expect(await createSubscription({ ...choice, requestKey: KEY })).toEqual({
      ok: false,
      error: 'override_ends_on_invalid',
      featureKey: 'packs.client',
    });
  });

  it('rethrows anything else', async () => {
    start.mockRejectedValueOnce(new Error('db down'));
    await expect(createSubscription({ ...choice, requestKey: KEY })).rejects.toThrow('db down');
  });

  // SAFETY: mutation check: moved `await platformOperator()` after the parse in createSubscription -> this test failed (the 403 became a ZodError)
  it('refuses a non-operator before the request is read or anything is created', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(createSubscription({ ...choice, members: 'x' as never, requestKey: KEY })).rejects.toThrow('403');
    expect(start).not.toHaveBeenCalled();
  });
});

describe('grantComplimentary (server action)', () => {
  const request = { accountId: SARA, endsOn: '2027-02-28', reason: 'University partnership: graduate cohort, 2026' };

  it('gives Plus with the reason and the account id', async () => {
    expect(await grantComplimentary(request)).toEqual({ ok: true, value: null });
    expect(give).toHaveBeenCalledWith(request);
  });

  it.each(['ends_on_required', 'reason_required', 'account_not_found', 'already_plus'] as const)(
    'answers %s as its code',
    async (code) => {
      give.mockRejectedValueOnce(new SubscriptionError(code));
      expect(await grantComplimentary(request)).toEqual({ ok: false, error: code });
    },
  );

  it('refuses a non-operator before anything is read or changed', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(grantComplimentary(request)).rejects.toThrow('403');
    expect(give).not.toHaveBeenCalled();
  });
});
