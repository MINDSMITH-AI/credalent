// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePlanResult } from '../domain/plans.ts';
import { usePlanFormController } from './usePlanFormController.ts';

// AIV-P5-027: the create form's controller. Synthetic plans only.
const createPlan = vi.fn<(input: unknown) => Promise<CreatePlanResult>>();
vi.mock('../services/plans.ts', () => ({ createPlan: (input: unknown) => createPlan(input) }));

let wrapper: (props: { children: ReactNode }) => ReactNode;
beforeAll(async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  wrapper = ({ children }) => <IntlProvider {...intl}>{children}</IntlProvider>;
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function fill() {
  const hook = renderHook(() => usePlanFormController(), { wrapper });
  act(() => hook.result.current.onAudienceChange('candidate'));
  for (const [field, value] of [
    ['name', 'Plus for graduates'],
    ['description', 'Plus at a lower price for your first year after graduating.'],
    ['price', '29'],
  ] as const)
    act(() => hook.result.current.onChange(field, value));
  return hook;
}

describe('Scenario: Create a candidate plan as a draft', () => {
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
    const hook = renderHook(() => usePlanFormController(), { wrapper });
    for (const [field, value] of [
      ['name', 'Starter'],
      ['description', 'For agencies with one or two recruiters.'],
      ['price', '750'],
      ['members', '3'],
      ['liveJobs', '5'],
    ] as const)
      act(() => hook.result.current.onChange(field, value));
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
