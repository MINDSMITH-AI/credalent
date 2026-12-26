// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { askAccess, askAccessFromRequest } from '../services/supportAccess.ts';
import { useSupportAccessController } from './useSupportAccessController.ts';

// AIV-P5-060: what the console's panel sends.
vi.mock('../services/supportAccess.ts', () => ({
  askAccess: vi.fn(async () => ({})),
  askAccessFromRequest: vi.fn(async () => ({})),
  takeBackAccess: vi.fn(async () => ({})),
}));

it('an empty reason sends nothing', () => {
  const { result } = renderHook(() => useSupportAccessController({ workspaceId: 'w' }));
  act(() => result.current.onAsk('  '));
  expect(result.current.error).toBe('reason_required');
  expect(askAccess).not.toHaveBeenCalled();
});

it('from a support request it sends the request id, not a workspace', async () => {
  const { result } = renderHook(() => useSupportAccessController({ workspaceId: 'w', requestId: 'r' }));
  await act(async () => result.current.onAsk('Ticket 4418'));
  expect(askAccessFromRequest).toHaveBeenCalledWith({ requestId: 'r', reason: 'Ticket 4418' });
});
