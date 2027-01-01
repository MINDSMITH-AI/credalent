/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChangeOwnerController } from './useChangeOwnerController.ts';
import { useCloseJobController } from './useCloseJobController.ts';

// AIV-P1-801, R24: an audit reason is the person's own words. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-8000-000000001023';
const OWNER = '0190d4a2-0000-7000-8000-000000001024';
const refresh = vi.fn();
const loadUndecided = async () => null;
const closeJob = vi.fn();
const changeHiringOwner = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => vi.resetAllMocks());

describe('Scenario Outline: R24 An audit reason is my own words', () => {
  it.each([false, true])(
    'close (reopen: %s): empty on open and refused; what was typed is kept and sent',
    async (reopen) => {
      closeJob.mockResolvedValue({ ok: true });
      const { result } = renderHook(() => useCloseJobController(JOB, reopen, '', { closeJob, loadUndecided }));
      act(() => result.current.onOpenChange(true));
      expect(result.current.reason).toBe('');
      await act(async () => void (await result.current.onConfirm()));
      expect(result.current.reasonError).toBe(true);
      expect(closeJob).not.toHaveBeenCalled();
      act(() => result.current.onReasonChange('Position filled by an internal move'));
      // Closing and reopening the dialog keeps what the person wrote.
      act(() => result.current.onOpenChange(false));
      act(() => result.current.onOpenChange(true));
      await act(async () => void (await result.current.onConfirm()));
      expect(closeJob).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ jobId: JOB, reopen, reason: 'Position filled by an internal move' }),
      );
    },
  );

  it('hiring owner: empty on open, and Confirm waits for it', async () => {
    changeHiringOwner.mockResolvedValue({ ok: true });
    const change = { currentUserId: null, options: [{ userId: OWNER, name: 'Huda Client' }] };
    const { result } = renderHook(() => useChangeOwnerController(JOB, change, { changeHiringOwner }));
    act(() => result.current.onOpenChange(true));
    act(() => result.current.onOwnerChange(OWNER));
    expect([result.current.reason, result.current.canConfirm]).toEqual(['', false]);
    act(() => result.current.onReasonChange('Huda runs this team now'));
    expect(result.current.canConfirm).toBe(true);
    await act(() => result.current.onConfirm());
    expect(changeHiringOwner).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      ownerId: OWNER,
      reason: 'Huda runs this team now',
    });
  });
});
