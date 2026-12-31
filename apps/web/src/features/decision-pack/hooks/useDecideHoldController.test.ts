/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDecideHoldController } from './useDecideHoldController.ts';

vi.mock('../services/decideHold.ts', () => ({ decideHold: vi.fn() }));

describe('Scenario: Closing the hold dialog loses nothing (AIV-P1-787)', () => {
  it('keeps the choice and reason for the same person, and resets them for another', () => {
    const { result } = renderHook(() => useDecideHoldController({ packId: 'p' }));
    act(() => result.current.onOpen('a'));
    act(() => {
      result.current.onChoose('advance');
      result.current.onReasonChange('Typed');
    });
    act(() => result.current.onCancel());
    act(() => result.current.onOpen('a'));
    expect([result.current.choice, result.current.reason]).toEqual(['advance', 'Typed']);
    act(() => result.current.onOpen('b'));
    expect([result.current.choice, result.current.reason]).toEqual([null, '']);
  });
});
