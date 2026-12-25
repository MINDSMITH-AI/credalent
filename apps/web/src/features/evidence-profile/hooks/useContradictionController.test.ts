// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useContradictionController } from './useContradictionController.ts';

// AIV-P2-063: what "Confirm" on a flagged contradiction sends.
const ID = '0190d4a2-0000-7000-8000-0000000c0001';
const run = (resolveContradiction: () => Promise<{ ok: boolean }>) =>
  renderHook(() => useContradictionController({ resolveContradiction })).result;

describe('useContradictionController', () => {
  // SAFETY: mutation check: `ready` no longer asked for a reason -> this test failed
  it('sends nothing until a source, a reason and the limit are given', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true });
    const result = run(send);
    act(() => result.current.onOpenChange(ID, true));
    act(() => result.current.onChange({ standing: 'item-repo', note: ' ', limit: 'l' }));
    await act(async () => result.current.onConfirm());
    expect(send).not.toHaveBeenCalled();
    act(() => result.current.onChange({ standing: 'item-repo', note: 'n', limit: 'l' }));
    await act(async () => result.current.onConfirm());
    expect(send).toHaveBeenCalledWith({ comparisonId: ID, standingItemId: 'item-repo', note: 'n', limit: 'l' });
    expect(result.current.openId).toBeNull();
  });

  it('"Both stand" sends no standing item, and a failure keeps the dialog open', async () => {
    const send = vi.fn().mockRejectedValue(new Error('down'));
    const result = run(send);
    act(() => result.current.onOpenChange(ID, true));
    act(() => result.current.onChange({ standing: 'both', note: 'n', limit: 'l' }));
    await act(async () => result.current.onConfirm());
    expect(send).toHaveBeenCalledWith({ comparisonId: ID, standingItemId: null, note: 'n', limit: 'l' });
    expect(result.current).toMatchObject({ failed: true, openId: ID });
  });
});
