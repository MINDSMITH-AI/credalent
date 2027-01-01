/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecordHireController } from './useRecordHireController.ts';

// AIV-P1-801, R24: the hire's reason is the person's own words. Synthetic opaque ids only.
const PACK = '0190d4a2-0000-7000-8000-000000001290';
const SARA = '0190d4a2-0000-7000-8000-000000001291';
const refresh = vi.fn();
const recordHire = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => vi.resetAllMocks());

describe('Scenario: The audit records what I confirmed', () => {
  it('the preview opens with an empty reason and records nothing without one; the typed text is what is recorded', async () => {
    recordHire.mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useRecordHireController({ packId: PACK }, { recordHire }));
    act(() => result.current.onOpen(SARA));
    expect(result.current.reason).toBe('');
    await act(async () => void (await result.current.onConfirm()));
    expect(recordHire).not.toHaveBeenCalled();
    act(() => result.current.onReasonChange('Offer accepted after Round 2.'));
    await act(() => result.current.onConfirm());
    expect(recordHire).toHaveBeenCalledExactlyOnceWith({
      packId: PACK,
      candidateId: SARA,
      reason: 'Offer accepted after Round 2.',
    });
  });

  it('keeps the typed reason when the same person is opened again, and resets it for another (AIV-P1-787)', () => {
    const { result } = renderHook(() => useRecordHireController({ packId: PACK }, { recordHire }));
    act(() => result.current.onOpen(SARA));
    act(() => result.current.onReasonChange('Typed'));
    act(() => result.current.onCancel());
    act(() => result.current.onOpen(SARA));
    expect(result.current.reason).toBe('Typed');
    act(() => result.current.onOpen('other'));
    expect(result.current.reason).toBe('');
  });
});
