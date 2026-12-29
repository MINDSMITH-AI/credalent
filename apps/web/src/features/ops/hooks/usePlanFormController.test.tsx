// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePlanResult, EditPlanResult, Feature, Plan } from '../domain/plans.ts';
import { PlanFormClient } from '@/app/(ops)/ops/billing/plans/new/PlanFormClient.tsx';
import { usePlanFormController } from './usePlanFormController.ts';

// AIV-P5-027: the create form's controller. Synthetic plans only.
const createPlan = vi.fn<(input: unknown) => Promise<CreatePlanResult>>();
const editPlan = vi.fn<(input: unknown) => Promise<EditPlanResult>>();
vi.mock('../services/plans.ts', () => ({
  createPlan: (input: unknown) => createPlan(input),
  editPlan: (input: unknown) => editPlan(input),
}));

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
  { key: 'packs.client', label: 'Client shortlist page', group: 'branding', type: 'on_off', routes: ['/packs'] },
];

let wrapper: (props: { children: ReactNode }) => ReactNode;
beforeAll(async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  wrapper = ({ children }) => <IntlProvider {...intl}>{children}</IntlProvider>;
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function fill() {
  const hook = renderHook(() => usePlanFormController(master), { wrapper });
  act(() => hook.result.current.onAudienceChange('candidate'));
  for (const [field, value] of [
    ['name', 'Plus for graduates'],
    ['description', 'Plus at a lower price for your first year after graduating.'],
    ['price', '29'],
  ] as const)
    act(() => hook.result.current.onChange(field, value));
  return hook;
}

function fillWorkspace() {
  const hook = renderHook(() => usePlanFormController(master), { wrapper });
  for (const [field, value] of [
    ['name', 'Team'],
    ['description', 'For agencies and small hiring teams.'],
    ['price', '1450'],
    ['members', '10'],
    ['liveJobs', '5'],
  ] as const)
    act(() => hook.result.current.onChange(field, value));
  return hook;
}

describe('Scenario: Create a candidate plan as a draft', () => {
  // SAFETY: mutation check: made onPreview save the plan straight away -> this test failed (createPlan was called)
  it('previews first and sends nothing until "Save as draft"', () => {
    const hook = fill();
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('preview');
    expect(hook.result.current.preview?.price).toEqual({ amountMinor: 2900, currency: 'AED' });
    expect(createPlan).not.toHaveBeenCalled();
  });

  it('goes back to edit, and shows the saved state after the draft is stored', async () => {
    createPlan.mockResolvedValue({ ok: true, id: '0190d4a2-0000-7000-8000-00000000b001' });
    const hook = fill();
    act(() => hook.result.current.onPreview());
    act(() => hook.result.current.onBack());
    expect(hook.result.current.step).toBe('edit');
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(createPlan).toHaveBeenCalledOnce();
    expect(hook.result.current.step).toBe('saved');
  });

  it('stays on the form with the error beside its field, and sends nothing, when a field is wrong', () => {
    const hook = fill();
    act(() => hook.result.current.onChange('price', 'twenty nine'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.errors).toEqual({ price: 'price_invalid' });
    expect(createPlan).not.toHaveBeenCalled();
  });

  it('shows a server refusal of one field beside it, back on the form', async () => {
    createPlan.mockResolvedValue({ ok: false, error: 'name_required' });
    const hook = fill();
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.errors).toEqual({ name: 'name_required' });
  });

  it('says nothing was saved for anything unexpected (a 403, a network failure), and stays on the preview', async () => {
    createPlan.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    const hook = fill();
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(hook.result.current.failure).toBe('failed');
    expect(hook.result.current.step).toBe('preview');
    expect(hook.result.current.saving).toBe(false);
  });

  it('closes the preview when a field changes, so a stale card is never the one saved', () => {
    const hook = fill();
    act(() => hook.result.current.onPreview());
    act(() => hook.result.current.onChange('price', '39'));
    expect(hook.result.current.step).toBe('edit');
  });

  // SAFETY: mutation check: removed setStep from onAudienceChange -> this test failed (the workspace card stayed with Save as draft)
  it('closes the preview when the audience changes, so a card of another plan is never saved', () => {
    const hook = renderHook(() => usePlanFormController(master), { wrapper });
    for (const [field, value] of [
      ['name', 'Starter'],
      ['description', 'For agencies with one or two recruiters.'],
      ['price', '750'],
      ['members', '3'],
      ['liveJobs', '5'],
    ] as const)
      act(() => hook.result.current.onChange(field, value));
    act(() => hook.result.current.onFeatureChange('evidence.checks', '200'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.preview?.audience).toBe('workspace');
    act(() => hook.result.current.onAudienceChange('candidate'));
    expect(hook.result.current.step).toBe('edit');
    expect(createPlan).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: sent fieldsOf(values) instead of the checked preview -> this test failed (the untrimmed name was sent)
  it('saves exactly the checked plan it showed, trimmed, not a fresh read of the fields', async () => {
    createPlan.mockResolvedValue({ ok: true, id: '0190d4a2-0000-7000-8000-00000000b001' });
    const hook = fill();
    act(() => hook.result.current.onChange('name', '  Plus for graduates  '));
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(createPlan).toHaveBeenCalledWith(expect.objectContaining({ name: 'Plus for graduates' }));
  });

  it('keeps the name, description and price when the audience changes, and starts the rest fresh', () => {
    const hook = fill();
    act(() => hook.result.current.onAudienceChange('workspace'));
    expect(hook.result.current.values).toMatchObject({
      audience: 'workspace',
      name: 'Plus for graduates',
      price: '29',
      vat: 'excluded',
      members: '',
    });
  });
});

describe('Features of a workspace plan (AIV-P5-040)', () => {
  it('lists the features the plan sets one by one, not the Members its own field holds', () => {
    const hook = fillWorkspace();
    expect(hook.result.current.features.map((f) => f.key)).toEqual([
      'evidence.checks',
      'interviews.live',
      'packs.client',
    ]);
    expect(hook.result.current.masterCount).toBe(4);
  });

  it('sends every feature by key with the previewed plan: a number, Off, On, or an add-on with its price in minor units', async () => {
    createPlan.mockResolvedValue({ ok: true, id: '0190d4a2-0000-7000-8000-00000000b002' });
    const hook = fillWorkspace();
    act(() => hook.result.current.onFeatureChange('evidence.checks', '500'));
    act(() => hook.result.current.onFeatureChange('interviews.live', 'addon'));
    act(() => hook.result.current.onAddonPriceChange('interviews.live', '300'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('preview');
    await act(async () => hook.result.current.onSave());
    expect(createPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        features: {
          'evidence.checks': { kind: 'number', value: 500 },
          'interviews.live': { kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } },
          'packs.client': { kind: 'off' },
        },
      }),
    );
  });

  it('shows a wrong value beside its feature, sends nothing, and clears it when that feature changes', () => {
    const hook = fillWorkspace();
    act(() => hook.result.current.onFeatureChange('evidence.checks', '-1'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.errors).toEqual({ features: { 'evidence.checks': 'feature_negative' } });
    act(() => hook.result.current.onFeatureChange('evidence.checks', '5'));
    expect(hook.result.current.errors.features).toEqual({});
    expect(createPlan).not.toHaveBeenCalled();
  });

  it('refuses a number that is not a number, and an add-on with no price', () => {
    const hook = fillWorkspace();
    act(() => hook.result.current.onFeatureChange('evidence.checks', 'lots'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.errors.features).toEqual({ 'evidence.checks': 'feature_not_a_number' });
    act(() => hook.result.current.onFeatureChange('evidence.checks', '5'));
    act(() => hook.result.current.onFeatureChange('interviews.live', 'addon'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.errors.features).toEqual({ 'interviews.live': 'feature_addon_price' });
  });

  it('shows a server refusal of one feature beside that feature, back on the form', async () => {
    createPlan.mockResolvedValue({ ok: false, error: 'feature_negative', featureKey: 'evidence.checks' });
    const hook = fillWorkspace();
    act(() => hook.result.current.onFeatureChange('evidence.checks', '500'));
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.errors).toEqual({ features: { 'evidence.checks': 'feature_negative' } });
  });

  // SAFETY: mutation check: set the error beside the feature whatever its key -> this test failed (the refusal showed nothing on the preview)
  it.each([
    ['feature_unknown', 'new.feature'],
    ['feature_missing', 'new.feature'],
    ['feature_unknown', 'core.members'],
  ] as const)(
    'stays on the preview and says the master changed when the server refuses %s for %s, a feature this form does not list',
    async (error, featureKey) => {
      createPlan.mockResolvedValue({ ok: false, error, featureKey });
      const hook = fillWorkspace();
      act(() => hook.result.current.onFeatureChange('evidence.checks', '500'));
      act(() => hook.result.current.onPreview());
      await act(async () => hook.result.current.onSave());
      expect(hook.result.current.step).toBe('preview');
      expect(hook.result.current.failure).toBe('master_changed');
      expect(hook.result.current.errors).toEqual({});
      expect(hook.result.current.saving).toBe(false);
    },
  );

  // SAFETY: mutation check: removed the TYPE_CHANGED test from onSave -> this test failed (the refusal showed beside the feature)
  it.each(['feature_choice', 'feature_choice_addon', 'feature_not_a_number'] as const)(
    'says the master changed when the server refuses %s for a feature this form lists: its type changed under the form',
    async (error) => {
      createPlan.mockResolvedValue({ ok: false, error, featureKey: 'packs.client' });
      const hook = fillWorkspace();
      act(() => hook.result.current.onFeatureChange('evidence.checks', '500'));
      act(() => hook.result.current.onPreview());
      await act(async () => hook.result.current.onSave());
      expect(hook.result.current.step).toBe('preview');
      expect(hook.result.current.failure).toBe('master_changed');
      expect(hook.result.current.errors).toEqual({});
    },
  );

  it('closes the preview when a feature changes, so a stale card is never the one saved', () => {
    const hook = fillWorkspace();
    act(() => hook.result.current.onFeatureChange('evidence.checks', '500'));
    act(() => hook.result.current.onPreview());
    act(() => hook.result.current.onFeatureChange('packs.client', 'on'));
    expect(hook.result.current.step).toBe('edit');
  });
});

const starter: Plan = {
  id: '0190d4a2-0000-7000-8000-00000000b001',
  audience: 'workspace',
  name: 'Starter',
  description: 'For agencies with one or two recruiters.',
  pricing: 'list',
  price: { amountMinor: 75_000, currency: 'AED' },
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 3,
  liveJobs: 5,
  extraMember: { amountMinor: 12_050, currency: 'AED' },
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {
    'evidence.checks': { kind: 'number', value: 200 },
    'interviews.live': { kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } },
    'packs.client': { kind: 'off' },
  },
  status: 'draft',
  isDefault: false,
  updatedAt: '2026-12-01T10:00:00.000Z',
};
const editStarter = () => renderHook(() => usePlanFormController(master, starter), { wrapper });

describe('Scenario: free trial and unlimited plans (AIV-P5-076)', () => {
  it('sends no price or period for a free trial, and "unlimited" for a ticked limit', async () => {
    createPlan.mockResolvedValue({ ok: true, id: starter.id });
    const hook = fillWorkspace();
    act(() => hook.result.current.onChange('pricing', 'free_trial'));
    expect(hook.result.current.values.trial).toBe('14');
    act(() => hook.result.current.onChange('liveJobs', 'unlimited'));
    act(() => hook.result.current.onFeatureChange('evidence.checks', '10'));
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(createPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        pricing: 'free_trial',
        price: null,
        period: null,
        trialDays: 14,
        membersIncluded: 10,
        liveJobs: 'unlimited',
        extraMember: null,
      }),
    );
  });
});

describe('Scenario: Edit a draft (AIV-P5-077)', () => {
  it('opens filled in with the saved draft, and nothing is different yet', () => {
    const hook = editStarter();
    expect(hook.result.current.editing).toEqual({ name: 'Starter' });
    expect(hook.result.current.values).toMatchObject({
      price: '750',
      members: '3',
      liveJobs: '5',
      extraMember: '120.50',
      addonPrices: { 'interviews.live': '300' },
    });
    act(() => hook.result.current.onChange('reason', 'Finance asked for the 2027 list price'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.changes).toEqual([]);
  });

  // SAFETY: mutation check: made onPreview save straight away -> this test failed (editPlan was called)
  it('previews the changes, keeps the values on "Back to edit", and writes only on "Save changes"', async () => {
    editPlan.mockResolvedValue({ ok: true });
    const hook = editStarter();
    act(() => hook.result.current.onChange('price', '790'));
    act(() => hook.result.current.onChange('liveJobs', '8'));
    act(() => hook.result.current.onChange('reason', 'Finance asked for the 2027 list price'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.changes).toEqual(['Price in AED: AED\u00a0750 → AED\u00a0790', 'Live jobs: 5 → 8']);
    act(() => hook.result.current.onBack());
    expect(hook.result.current.values.price).toBe('790');
    expect(editPlan).not.toHaveBeenCalled();
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(editPlan).toHaveBeenCalledWith({
      planId: starter.id,
      expectedUpdatedAt: starter.updatedAt,
      reason: 'Finance asked for the 2027 list price',
      fields: expect.objectContaining({ price: { amountMinor: 79_000, currency: 'AED' }, liveJobs: 8 }),
    });
    expect(createPlan).not.toHaveBeenCalled();
    expect(hook.result.current.step).toBe('saved');
  });

  it('shows no preview without a reason of 10 characters', () => {
    const hook = editStarter();
    act(() => hook.result.current.onChange('reason', 'typo'));
    act(() => hook.result.current.onPreview());
    expect(hook.result.current.step).toBe('edit');
    expect(hook.result.current.errors.reason).toBe('reason_required');
  });

  it('keeps the form and names the refusal when the plan changed meanwhile', async () => {
    editPlan.mockResolvedValue({ ok: false, error: 'changed' });
    const hook = editStarter();
    act(() => hook.result.current.onChange('price', '790'));
    act(() => hook.result.current.onChange('reason', 'Finance asked for the 2027 list price'));
    act(() => hook.result.current.onPreview());
    await act(async () => hook.result.current.onSave());
    expect(hook.result.current.step).toBe('preview');
    expect(hook.result.current.failure).toBe('changed');
  });
});

const showPlanForm = (draft?: Plan) =>
  render(<PlanFormClient features={master} {...(draft && { draft })} />, { wrapper });
const preview = () => userEvent.click(screen.getByRole('button', { name: 'Preview pricing card' }));
const invalid = () => [...document.querySelectorAll('input[aria-invalid="true"]')];

const fillTeam = async () => {
  for (const [name, value] of [
    ['Plan name', 'Team'],
    ['One-line description', 'For agencies.'],
    ['Price in AED', '1450'],
    ['Members included', '10'],
    ['Live jobs', '5'],
    ['Evidence checks', '200'],
  ] as const)
    await userEvent.type(screen.getByRole('textbox', { name }), value);
};

describe('Scenario: A refused or previewed plan takes the reader there (AIV-P2-236)', () => {
  const scrolled = vi.fn<(this: Element, options?: unknown) => void>();
  beforeEach(() => {
    Element.prototype.scrollIntoView = function (options) {
      scrolled.call(this, options);
    };
  });
  it('focuses the Reason left empty, far below, and scrolls it into view', async () => {
    showPlanForm(starter);
    await preview();
    const reason = screen.getByRole('textbox', { name: 'Reason' });
    expect(document.activeElement).toBe(reason);
    expect(scrolled.mock.contexts).toContain(reason);
    expect(scrolled).toHaveBeenCalledWith({ block: 'center' });
  });

  it('marks every empty field of a new plan at once, and focuses the first', async () => {
    showPlanForm();
    await preview();
    for (const name of ['Plan name', 'One-line description', 'Price in AED', 'Members included', 'Live jobs'])
      expect(screen.getByRole('textbox', { name }).getAttribute('aria-invalid')).toBe('true');
    const checks = screen.getByRole('textbox', { name: 'Evidence checks', description: /Enter a number\./ });
    expect(invalid()).toContain(checks);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Plan name' }));
  });

  it('goes to the field a refused save names', async () => {
    createPlan.mockResolvedValue({ ok: false, error: 'name_required' });
    showPlanForm();
    await fillTeam();
    await preview();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Plan name' }));
  });

  it('focuses a missing add-on price, not the choice above it', async () => {
    showPlanForm();
    await fillTeam();
    await userEvent.click(screen.getByRole('radio', { name: 'Add-on' }));
    await preview();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Add-on price in AED a month' }));
  });

  it('focuses the chosen radio of a switch a refused save names', async () => {
    createPlan.mockResolvedValue({ ok: false, error: 'feature_missing', featureKey: 'packs.client' });
    showPlanForm();
    await fillTeam();
    await preview();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const group = screen.getByRole('radiogroup', { name: 'Client shortlist page' });
    expect(document.activeElement).toBe(within(group).getByRole('radio', { name: 'Off' }));
  });

  it('brings the preview into view and focuses its heading', async () => {
    showPlanForm(starter);
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'Finance asked for this');
    await preview();
    const heading = screen.getByRole('heading', { name: 'Preview: how it appears to buyers' });
    expect(document.activeElement).toBe(heading);
    expect(scrolled.mock.contexts).toContain(heading);
  });

  it('shows a whole price without decimals and fils with two', () => {
    showPlanForm({ ...starter, price: { amountMinor: 49_950, currency: 'AED' } });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Price in AED' }).value).toBe('499.50');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Extra member' }).value).toBe('120.50');
  });
});
