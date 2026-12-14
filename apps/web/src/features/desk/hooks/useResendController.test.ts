/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { YouItem } from '../domain/desk.ts';
import { useResendController } from './useResendController.ts';

// AIV-P1-497: "Send again" sends the address only when the member changed it, and says why nothing was sent.
const refresh = vi.fn();
const resend = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/evidence-requests', () => ({ resendEvidenceRequest: (input: unknown) => resend(input) }));

const sara: YouItem & { kind: 'undelivered' } = {
  kind: 'undelivered',
  key: 'u',
  requestId: 'r1',
  job: 'Senior AI Engineer',
  candidate: 'Sara Al Qahtani',
  failure: 'bounced',
  message: 'Hi Sara,',
  address: 'sara.alqahtani@example.com',
  since: new Date('2026-11-20T09:00:00.000Z'),
  age: 1,
};

const opened = () => {
  const hook = renderHook(() => useResendController());
  act(() => hook.result.current.onOpen(sara));
  return hook;
};

beforeEach(() => {
  resend.mockReset().mockResolvedValue({ status: 'sent' });
});

describe('useResendController', () => {
  it('opens with the address on record and sends no address when it is unchanged (or only in another case)', async () => {
    const { result } = opened();
    expect(result.current.address).toBe('sara.alqahtani@example.com');
    act(() => result.current.onAddressChange(' Sara.AlQahtani@example.com '));
    await act(() => result.current.onConfirm());
    expect(resend).toHaveBeenCalledWith({ requestId: 'r1' });
  });

  it('sends the corrected address when the member changed it', async () => {
    const { result } = opened();
    act(() => result.current.onAddressChange(' sara.new@example.com '));
    await act(() => result.current.onConfirm());
    expect(resend).toHaveBeenCalledWith({ requestId: 'r1', address: 'sara.new@example.com' });
  });

  it.each([
    ['invalidEmail', 'invalidEmail'],
    ['emailTaken', 'emailTaken'],
    ['noEmail', 'failed'],
  ] as const)('an outcome of %s rejects the confirm and the preview says %s', async (status, error) => {
    resend.mockResolvedValue({ status });
    const { result } = opened();
    await act(async () => {
      await expect(result.current.onConfirm()).rejects.toThrow(status);
    });
    expect(result.current.error).toBe(error);
    expect(refresh).not.toHaveBeenCalled();
  });
});
