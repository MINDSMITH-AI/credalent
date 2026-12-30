// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNewRequestController } from './useNewRequestController.ts';

// AIV-P2-245: "New request" on a company's Support tab has that company chosen, and it cannot be changed. Synthetic.
const FALCON = '0190d4a2-0000-7000-8000-0000000000b2';
const service = vi.hoisted(() => ({
  listCustomerWorkspaces: vi.fn(async () => [{ id: '0190d4a2-0000-7000-8000-0000000000b2', name: 'QA Blue Falcon' }]),
  createCustomerRequest: vi.fn(async (_input: unknown) => ({})),
}));
vi.mock('../services/support.ts', () => service);
afterEach(cleanup);

// SAFETY: mutation check: left `empty()` without the company -> this test failed
it('starts with the company chosen, fixed, and sends it', async () => {
  const { result } = renderHook(() => useNewRequestController(FALCON));
  await act(async () => result.current.onOpenChange(true));
  expect(result.current.form?.workspaceId).toBe(FALCON);
  expect(result.current.fixed).toBe(true);
  await act(async () => result.current.onSubmit());
  await waitFor(() => expect(result.current.saved).toBe(true));
  expect(service.createCustomerRequest).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: FALCON }));
});

it('chooses none and leaves the choice open on the console’s list', async () => {
  const { result } = renderHook(() => useNewRequestController());
  await act(async () => result.current.onOpenChange(true));
  expect(result.current.form?.workspaceId).toBe('');
  expect(result.current.fixed).toBe(false);
});
