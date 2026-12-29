// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useDeletionStatusController } from './useDeletionStatusController.ts';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('../services/markDeletion.ts', () => ({ markDeletion: async () => 'erasing' }));

// SAFETY: mutation check: ignored the 'erasing' answer in useDeletionStatusController -> this test failed
it('keeps the change open when "Done" is refused because the erasure is still running', async () => {
  const { result } = renderHook(() => useDeletionStatusController({ workspaceId: 'w', requestId: 'r' }));
  act(() => result.current.onOpenChange(true));
  let kept: unknown;
  await act(async () => void (kept = await result.current.onConfirm()));
  expect(kept).toBe(false);
  expect(result.current).toMatchObject({ open: true, refused: 'erasing' });
});
