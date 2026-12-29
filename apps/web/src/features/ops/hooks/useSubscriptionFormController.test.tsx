// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FirstInvoice, Plan, SubscriptionResult } from '../domain/subscriptions.ts';
import { useSubscriptionFormController } from './useSubscriptionFormController.ts';

// AIV-P5-028: the create form's controller. Synthetic plans and ids only.
const previewSubscription = vi.fn<(input: unknown) => Promise<SubscriptionResult<FirstInvoice>>>();
const createSubscription = vi.fn<(input: unknown) => Promise<SubscriptionResult<{ id: string }>>>();
const grantComplimentary = vi.fn<(input: unknown) => Promise<SubscriptionResult<null>>>();
const searchWorkspaces = vi.fn<(input: unknown) => Promise<{ rows: { id: string; name: string }[] }>>();
vi.mock('../services/subscriptions.ts', () => ({
  previewSubscription: (input: unknown) => previewSubscription(input),
  createSubscription: (input: unknown) => createSubscription(input),
  grantComplimentary: (input: unknown) => grantComplimentary(input),
}));
vi.mock('../services/searchWorkspaces.ts', () => ({ searchWorkspaces: (input: unknown) => searchWorkspaces(input) }));

const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000a1';
const SARA = '0190d4a2-0000-7000-8000-0000000000b1';
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const team: Plan = {
  id: '0190d4a2-0000-7000-8000-0000000000d1',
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
};
const invoice: FirstInvoice = {
  planName: 'Team',
  members: 10,
  period: 'monthly',
  base: aed(145_000),
  extra: null,
  addOns: [],
  net: aed(145_000),
  country: 'United Arab Emirates',
  vatTreatment: 'standard',
  vatRateBp: 500,
  vat: aed(7_250),
  total: aed(152_250),
  dueOn: '2026-12-31',
};

beforeEach(() => {
  vi.clearAllMocks();
  previewSubscription.mockResolvedValue({ ok: true, value: invoice });
  createSubscription.mockResolvedValue({ ok: true, value: { id: 'sub-1' } });
  grantComplimentary.mockResolvedValue({ ok: true, value: null });
  searchWorkspaces.mockResolvedValue({ rows: [{ id: WORKSPACE, name: 'Sample Logistics LLC' }] });
});
afterEach(cleanup);

const candidate = () => {
  const hook = renderHook(() => useSubscriptionFormController([team], '2026-11-29', []));
  act(() => hook.result.current.onKindChange('candidate'));
  act(() => hook.result.current.onChange('accountId', SARA));
  return hook;
};

async function chooseWorkspace() {
  const hook = renderHook(() => useSubscriptionFormController([team], '2026-11-29', []));
  await act(async () => hook.result.current.search.onSearch());
  act(() => hook.result.current.search.onPick({ id: WORKSPACE, name: 'Sample Logistics LLC' }));
  act(() => hook.result.current.onChange('reason', 'Pilot agreement'));
  return hook;
}

describe('Scenario: A workspace moves from trial to Team', () => {
  it('finds a workspace by name and chooses it', async () => {
    const hook = renderHook(() => useSubscriptionFormController([team], '2026-11-29', []));
    act(() => hook.result.current.search.onQueryChange('Sample'));
    await act(async () => hook.result.current.search.onSearch());
    expect(searchWorkspaces).toHaveBeenCalledWith({ query: 'Sample', page: 1 });
    expect(hook.result.current.search.results).toEqual([{ id: WORKSPACE, name: 'Sample Logistics LLC' }]);
    act(() => hook.result.current.search.onPick({ id: WORKSPACE, name: 'Sample Logistics LLC' }));
    expect(hook.result.current.values.workspace?.id).toBe(WORKSPACE);
    expect(hook.result.current.search.results).toBeNull();
  });

  // SAFETY: mutation check: made onPreview create the subscription straight away -> this test failed (createSubscription was called)
  // SAFETY: mutation check: removed the reset in onPick -> this test failed (the first workspace's add-on and override stayed)
  it('forgets what was agreed for one workspace when another is chosen, and keeps it for the same one', async () => {
    const hook = await chooseWorkspace();
    act(() => hook.result.current.onToggleAddOn('interviews.live'));
    act(() => hook.result.current.onOverride('packs.client', { value: 'on', endsOn: '2027-03-01' }));
    act(() => hook.result.current.search.onPick({ id: WORKSPACE, name: 'Sample Logistics LLC' }));
    expect(hook.result.current.values).toMatchObject({ addOns: ['interviews.live'], reason: 'Pilot agreement' });
    act(() => hook.result.current.search.onPick({ id: SARA, name: 'Gulf Talent Partners' }));
    expect(hook.result.current.values).toMatchObject({ addOns: [], overrides: {}, reason: '' });
  });

  it('previews the server’s first invoice and creates nothing until "Create subscription"', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    expect(previewSubscription).toHaveBeenCalledWith({
      workspaceId: WORKSPACE,
      planId: team.id,
      members: 10,
      period: 'monthly',
      startsOn: '2026-11-29',
      payment: 'invoice',
      addOns: [],
      overrides: [],
      reason: 'Pilot agreement',
    });
    expect(hook.result.current.step).toBe('preview');
    expect(hook.result.current.invoice?.total).toEqual(aed(152_250));
    expect(createSubscription).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: made onCreate send a fresh read of the fields instead of the previewed request -> this test failed (members 12 was sent)
  it('creates exactly the choice that was previewed, with the key of the form and no amount', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    await act(async () => hook.result.current.onCreate());
    const sent = createSubscription.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ workspaceId: WORKSPACE, planId: team.id, members: 10, period: 'monthly' });
    expect(sent['requestKey']).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(Object.keys(sent)).not.toContain('total');
    expect(hook.result.current.step).toBe('created');
  });

  it('closes the preview when anything changes, so a stale preview is never the one created', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    act(() => hook.result.current.onChange('members', '12'));
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.invoice).toBeNull();
    await act(async () => hook.result.current.onPreview());
    await act(async () => hook.result.current.onCreate());
    expect(createSubscription.mock.calls[0]?.[0]).toMatchObject({ members: 12 });
  });

  it('keeps the key of the form for a retry, and takes a new one when the choice changes', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    createSubscription.mockRejectedValueOnce(new Error('network'));
    await act(async () => hook.result.current.onCreate().catch(() => false));
    await act(async () => hook.result.current.onCreate());
    act(() => hook.result.current.onChange('members', '12'));
    await act(async () => hook.result.current.onPreview());
    await act(async () => hook.result.current.onCreate());
    const keys = createSubscription.mock.calls.map(([input]) => (input as { requestKey: string }).requestKey);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('shows a refusal of the server beside its field, and one about the whole change as a failure', async () => {
    const hook = await chooseWorkspace();
    previewSubscription.mockResolvedValueOnce({ ok: false, error: 'period_invalid' });
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.errors).toEqual({ period: 'period_invalid' });
    expect(hook.result.current.step).toBe('edit');
    previewSubscription.mockResolvedValueOnce({ ok: false, error: 'vat_missing' });
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.failure).toBe('vat_missing');
  });

  it('rejects when the call throws, so the shared banner says nothing was created, and the preview stays', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    createSubscription.mockRejectedValueOnce(new Error('db down'));
    await act(async () => {
      await expect(hook.result.current.onCreate()).rejects.toThrow('db down');
    });
    expect(hook.result.current.step).toBe('preview');
  });

  it('resolves false for a refusal the form shows itself, so the banner shows no error of its own', async () => {
    const hook = await chooseWorkspace();
    await act(async () => hook.result.current.onPreview());
    createSubscription.mockResolvedValueOnce({ ok: false, error: 'workspace_has_subscription' });
    let result: unknown;
    await act(async () => {
      result = await hook.result.current.onCreate();
    });
    expect(result).toBe(false);
    expect(hook.result.current.errors).toEqual({ workspace: 'workspace_has_subscription' });
    expect(hook.result.current.step).toBe('edit');
  });

  it('asks the operator to choose a workspace first, without calling the server', async () => {
    const hook = renderHook(() => useSubscriptionFormController([team], '2026-11-29', []));
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.errors).toEqual({ workspace: 'workspace_invalid' });
    expect(previewSubscription).not.toHaveBeenCalled();
  });
});

describe('Scenario: Complimentary Plus needs an end date and a reason', () => {
  it('shows both errors and creates nothing without an end date and a reason', async () => {
    const hook = candidate();
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.errors).toEqual({ endsOn: 'ends_on_required', reason: 'reason_required' });
    act(() => hook.result.current.onChange('endsOn', '2027-02-28'));
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.errors).toEqual({ reason: 'reason_required' });
    expect(grantComplimentary).not.toHaveBeenCalled();
  });

  it('previews without a server call (nothing is charged), then gives Plus with the reason', async () => {
    const hook = candidate();
    act(() => hook.result.current.onChange('endsOn', '2027-02-28'));
    act(() => hook.result.current.onChange('reason', 'University partnership: graduate cohort, 2026'));
    await act(async () => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('preview');
    expect(hook.result.current.invoice).toBeNull();
    expect(grantComplimentary).not.toHaveBeenCalled();
    await act(async () => hook.result.current.onCreate());
    expect(grantComplimentary).toHaveBeenCalledWith({
      accountId: SARA,
      endsOn: '2027-02-28',
      reason: 'University partnership: graduate cohort, 2026',
    });
    expect(hook.result.current.step).toBe('created');
  });

  it('shows an account that does not exist beside the account field', async () => {
    const hook = candidate();
    act(() => hook.result.current.onChange('endsOn', '2027-02-28'));
    act(() => hook.result.current.onChange('reason', 'University partnership: graduate cohort, 2026'));
    await act(async () => hook.result.current.onPreview());
    grantComplimentary.mockResolvedValueOnce({ ok: false, error: 'account_not_found' });
    await act(async () => hook.result.current.onCreate());
    expect(hook.result.current.errors).toEqual({ accountId: 'account_not_found' });
    expect(hook.result.current.step).toBe('edit');
  });
});
