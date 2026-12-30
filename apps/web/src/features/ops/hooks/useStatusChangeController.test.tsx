/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { onBellChanged } from '../services/bellCount.ts';
import { useStatusChangeController } from './useStatusChangeController.ts';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
const change = vi.fn(async () => ({ waiting: false }));
vi.mock('../services/changeWorkspaceStatus.ts', () => ({ changeWorkspaceStatus: () => change() }));

// AIV-P2-250: the menu's number goes at once when the last approval is decided.
it('has the bell read its number again once the change is saved, and not when it is refused', async () => {
  const read = vi.fn();
  const stop = onBellChanged(read);
  const { result } = renderHook(() => useStatusChangeController({ id: 'w1', name: 'Meridian Talent' }, 'approve'));
  change.mockRejectedValueOnce(new Error('refused'));
  await act(() => expect(result.current.onConfirm()).rejects.toThrow('refused'));
  expect(read).not.toHaveBeenCalled();
  await act(() => result.current.onConfirm());
  expect(read).toHaveBeenCalledTimes(1);
  stop();
});
