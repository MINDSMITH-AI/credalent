// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePlanResult } from '../domain/plans.ts';
import { usePlanFormController } from './usePlanFormController.ts';

// AIV-P5-027: the create form's controller. Synthetic plans only.
const createPlan = vi.fn<(input: unknown) => Promise<CreatePlanResult>>();
vi.mock('../services/plans.ts', () => ({ createPlan: (input: unknown) => createPlan(input) }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function fill() {
  const hook = renderHook(() => usePlanFormController());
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
