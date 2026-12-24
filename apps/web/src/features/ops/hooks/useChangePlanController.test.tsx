// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanChangePreview, PlanResult } from '../domain/account.ts';
import { useChangePlanController } from './useChangePlanController.ts';

// AIV-P5-057: the change dialog's controller. Synthetic ids only.
const preview = vi.fn<(input: unknown) => Promise<PlanResult<PlanChangePreview>>>();
const confirm = vi.fn<(input: unknown) => Promise<PlanResult<void>>>();
vi.mock('../services/account.ts', () => ({
  previewWorkspacePlanChange: (input: unknown) => preview(input),
  confirmWorkspacePlanChange: (input: unknown) => confirm(input),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const shown: PlanChangePreview = {
  from: { planName: 'Team', members: 10 },
  to: { planName: 'Team', members: 12 },
  replaces: null,
  effectiveOn: '2026-12-01',
  renewsOn: '2026-12-01',
  currentNext: aed(145_000),
  next: aed(169_000),
  endedAddOns: [],
  basedOn: 0,
};
const current = { workspaceId: 'w', planId: 'team', members: 10, renewsOn: '2026-12-01' };
const open = () => {
  const hook = renderHook(() => useChangePlanController(current, [{ id: 'team', name: 'Team' }]));
  act(() => hook.result.current.onOpenChange(true));
  return hook;
};

beforeEach(() => {
  vi.clearAllMocks();
  confirm.mockResolvedValue({ ok: true, value: undefined });
});
afterEach(cleanup);

describe('Change plan or seats', () => {
  it('confirms what was shown: the preview’s start day goes with it', async () => {
    preview.mockResolvedValue({ ok: true, value: shown });
    const { result } = open();
    await act(async () => result.current.onPreview());
    act(() => result.current.onReasonChange('Agreed on a call'));
    await act(async () => void (await result.current.onConfirm()));
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveOn: '2026-12-01', basedOn: 0, members: 10 }),
    );
  });

  // SAFETY: mutation check: removed `if (request !== asked.current) return` -> this test failed
  it('drops the answer to a choice edited while the preview ran', async () => {
    const answer = Promise.withResolvers<PlanResult<PlanChangePreview>>();
    preview.mockReturnValue(answer.promise);
    const { result } = open();
    act(() => result.current.onPreview());
    act(() => result.current.onMembersChange('20'));
    await act(async () => answer.resolve({ ok: true, value: shown }));
    expect(result.current.preview).toBeNull();
    act(() => result.current.onReasonChange('Agreed on a call'));
    expect(result.current.canConfirm).toBe(false);
  });

  it('a preview that fails stays in the dialog as its failure state', async () => {
    preview.mockRejectedValue(new Error('network'));
    const { result } = open();
    await act(async () => result.current.onPreview());
    expect(result.current.refusal).toEqual({ ok: false, error: 'failed' });
    expect(result.current.preview).toBeNull();
  });
});
