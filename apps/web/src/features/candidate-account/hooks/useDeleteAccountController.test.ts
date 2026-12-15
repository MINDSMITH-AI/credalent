// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDeleteAccountController } from './useDeleteAccountController.ts';

vi.mock('../services/deleteAccount.ts', () => ({ deleteMyAccountAndData: vi.fn() }));

describe('useDeleteAccountController (AIV-P3-014)', () => {
  it('sends the typed email and shows why nothing was deleted; an error reads "failed"', async () => {
    const deleteMyAccountAndData = vi.fn(async (_input: unknown) => 'mismatch' as const);
    const { result } = renderHook(() => useDeleteAccountController({ deleteMyAccountAndData }));
    act(() => result.current.onOpenChange(true));
    act(() => result.current.onEmail('sara@example.com'));
    await act(async () => result.current.onSubmit());
    expect(deleteMyAccountAndData).toHaveBeenCalledWith({ email: 'sara@example.com' });
    expect(result.current.error).toBe('mismatch');
    deleteMyAccountAndData.mockRejectedValueOnce(new Error('network'));
    await act(async () => result.current.onSubmit());
    expect(result.current.error).toBe('failed');
    act(() => result.current.onOpenChange(false));
    expect([result.current.open, result.current.email, result.current.error]).toEqual([false, '', null]);
  });
});
