// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EndSubscriptionPreview, PlanResult } from '../domain/account.ts';
import { useEndSubscriptionController } from './useEndSubscriptionController.ts';

// AIV-P5-079: the end-subscription dialog's controller. Synthetic ids only.
const preview = vi.fn<(input: unknown) => Promise<PlanResult<EndSubscriptionPreview>>>();
const confirm = vi.fn<(input: unknown) => Promise<PlanResult<void>>>();
vi.mock('../services/account.ts', () => ({
  previewSubscriptionEnd: (input: unknown) => preview(input),
  confirmSubscriptionEnd: (input: unknown) => confirm(input),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const shown: EndSubscriptionPreview = {
  planName: 'Team',
  endsOn: '2027-01-01',
  defaultPlanName: 'Starter',
  locks: [{ key: 'packs.client', label: 'Client shortlist page', to: 'off' }],
};
const open = () => {
  const hook = renderHook(() => useEndSubscriptionController({ workspaceId: 'w', today: '2026-12-20', ended: false }));
  act(() => hook.result.current.onOpenChange(true));
  return hook;
};

beforeEach(() => {
  vi.clearAllMocks();
  preview.mockResolvedValue({ ok: true, value: shown });
  confirm.mockResolvedValue({ ok: true, value: undefined });
});
afterEach(cleanup);

describe('End subscription', () => {
  it('refuses no day and a past day beside the field, and asks the server nothing', async () => {
    const { result } = open();
    await act(async () => result.current.onPreview());
    expect(result.current.refusal).toEqual({ error: 'ends_on_required' });
    act(() => result.current.onEndsOnChange('2026-12-19'));
    await act(async () => result.current.onPreview());
    expect(result.current.refusal).toEqual({ error: 'ends_on_invalid' });
    expect(preview).not.toHaveBeenCalled();
    expect(result.current.canConfirm).toBe(false);
  });

  it('cannot confirm before a preview or without a reason, and confirms the day that was shown', async () => {
    const { result } = open();
    act(() => result.current.onEndsOnChange('2027-01-01'));
    act(() => result.current.onReasonChange('Agreed with the workspace admin'));
    expect(result.current.canConfirm).toBe(false);
    await act(async () => result.current.onPreview());
    expect(result.current.preview).toEqual(shown);
    act(() => result.current.onReasonChange('short'));
    expect(result.current.canConfirm).toBe(false);
    act(() => result.current.onReasonChange('Agreed with the workspace admin'));
    expect(result.current.canConfirm).toBe(true);
    await act(async () => void (await result.current.onConfirm()));
    expect(confirm).toHaveBeenCalledWith({
      workspaceId: 'w',
      endsOn: '2027-01-01',
      reason: 'Agreed with the workspace admin',
    });
    expect(result.current.done).toBe(true);
  });

  it('changing the day drops the preview, so a day that was not shown is never confirmed', async () => {
    const { result } = open();
    act(() => result.current.onEndsOnChange('2027-01-01'));
    await act(async () => result.current.onPreview());
    act(() => result.current.onEndsOnChange('2027-02-01'));
    expect(result.current.preview).toBeNull();
    expect(await result.current.onConfirm()).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with the refusal when the server refuses the confirm', async () => {
    confirm.mockResolvedValue({ ok: false, error: 'already_ended' });
    const { result } = open();
    act(() => result.current.onEndsOnChange('2027-01-01'));
    await act(async () => result.current.onPreview());
    await act(async () => void (await result.current.onConfirm()));
    expect(result.current.refusal).toEqual({ ok: false, error: 'already_ended' });
    expect(result.current.open).toBe(true);
    expect(result.current.done).toBe(false);
  });
});

describe('after the planned end is taken back (AIV-P2-240)', () => {
  it('drops the "will end" confirmation', async () => {
    const hook = renderHook(
      ({ ended }) => useEndSubscriptionController({ workspaceId: 'w', today: '2026-12-20', ended }),
      { initialProps: { ended: false } },
    );
    act(() => hook.result.current.onOpenChange(true));
    act(() => hook.result.current.onEndsOnChange('2027-01-01'));
    await act(async () => hook.result.current.onPreview());
    act(() => hook.result.current.onReasonChange('Agreed with the workspace admin'));
    await act(async () => void (await hook.result.current.onConfirm()));
    hook.rerender({ ended: true });
    expect(hook.result.current.done).toBe(true);
    hook.rerender({ ended: false });
    expect(hook.result.current.done).toBe(false);
  });
});
