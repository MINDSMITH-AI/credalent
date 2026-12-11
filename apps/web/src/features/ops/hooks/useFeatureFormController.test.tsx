// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Feature, FeatureResult } from '../domain/featureMaster.ts';
import { useFeatureFormController } from './useFeatureFormController.ts';

// AIV-P5-039: the add and edit card's controller. Synthetic features only.
const refresh = vi.fn();
const addFeature = vi.fn<(input: unknown) => Promise<FeatureResult>>();
const editFeature = vi.fn<(input: unknown) => Promise<FeatureResult>>();

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/featureMaster.ts', () => ({
  addFeature: (input: unknown) => addFeature(input),
  editFeature: (input: unknown) => editFeature(input),
}));

const jobs: Feature = { key: 'core.jobs', label: 'Live jobs', group: 'core', type: 'limit', routes: ['/jobs'] };

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

/** The card open on `feature` (or empty, to add), with a reason written. */
function open(feature?: Feature) {
  const hook = renderHook(() => useFeatureFormController(feature));
  act(() => hook.result.current.onOpenChange(true));
  act(() => hook.result.current.onReasonChange('One name per thing'));
  return hook;
}

describe('refusals of the whole change', () => {
  // Mutation run: returning false instead of throwing for a whole-change refusal made these tests fail.
  it.each(['unchanged', 'not_found', 'reason_required', 'type_in_use'] as const)(
    'rejects for %s, so the card shows its failure line, and names it',
    async (error) => {
      editFeature.mockResolvedValue({ ok: false, error });
      const hook = open(jobs);
      await act(async () => {
        await expect(hook.result.current.onConfirm()).rejects.toThrow(error);
      });
      expect(hook.result.current.failure).toBe(error);
      expect(refresh).not.toHaveBeenCalled();
    },
  );
});

describe('refusals of one field', () => {
  it('shows a key already in the master beside the key, and resolves false so the card stays open', async () => {
    addFeature.mockResolvedValue({ ok: false, error: 'key_taken' });
    const hook = open();
    act(() => {
      hook.result.current.onChange('label', 'Members');
      hook.result.current.onChange('key', 'core.members');
      hook.result.current.onChange('group', 'core');
      hook.result.current.onChange('type', 'limit');
      hook.result.current.onChange('routes', '/settings/people');
    });
    let confirmed: boolean | undefined;
    await act(async () => {
      confirmed = await hook.result.current.onConfirm();
    });
    expect(confirmed).toBe(false);
    expect(hook.result.current.errors).toEqual({ key: 'key_taken' });
    expect(hook.result.current.failure).toBeNull();
  });

  it('sends nothing while a field is missing', async () => {
    const hook = open();
    let confirmed: boolean | undefined;
    await act(async () => {
      confirmed = await hook.result.current.onConfirm();
    });
    expect(confirmed).toBe(false);
    expect(addFeature).not.toHaveBeenCalled();
    expect(Object.keys(hook.result.current.errors)).toEqual(['label', 'key', 'group', 'type', 'routes']);
  });
});

describe('a saved change', () => {
  it('sends the stored key with the edit, closes the card and refreshes the list', async () => {
    editFeature.mockResolvedValue({ ok: true });
    const hook = open(jobs);
    act(() => hook.result.current.onChange('label', 'Live jobs now'));
    await act(async () => {
      expect(await hook.result.current.onConfirm()).toBe(true);
    });
    expect(editFeature).toHaveBeenCalledWith({
      key: 'core.jobs',
      label: 'Live jobs now',
      group: 'core',
      type: 'limit',
      routes: ['/jobs'],
      reason: 'One name per thing',
    });
    expect(hook.result.current.open).toBe(false);
    expect(hook.result.current.done).toBe('Live jobs now');
    expect(refresh).toHaveBeenCalledOnce();
  });
});
