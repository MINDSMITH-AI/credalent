// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HandOverCard } from '../domain/members.ts';
import { useHandOverController } from './useHandOverController.ts';

// AIV-P2-206: the hand-over card's controller. The server action is the control; this only sends and shows.
const YARA = '0190d4a2-0000-7000-8000-00000000a002';
const card: HandOverCard = {
  owner: 'Ayesha Perera',
  step: 'choose',
  person: null,
  admins: [{ value: YARA, label: 'Yara R' }],
  undoEnds: null,
};
const held = () => {
  const waiting: ((value: { ok: boolean }) => void)[] = [];
  const send = vi.fn(() => new Promise<{ ok: boolean }>((resolve) => waiting.push(resolve)));
  return { send, finish: (ok: boolean) => waiting.shift()?.({ ok }) };
};

describe('useHandOverController', () => {
  it('starts on the first admin, closed, and closes the choice once a step goes through', async () => {
    const { send, finish } = held();
    const { result } = renderHook(() => useHandOverController(card, send));
    expect(result.current).toMatchObject({ selected: YARA, choosing: false, failed: false, pending: false });
    act(() => result.current.onChoosing(true));
    act(() => result.current.onSend({ intent: 'ask', userId: YARA }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: 'ask', userId: YARA });
    expect(result.current.pending).toBe(true);
    await act(async () => finish(true));
    expect(result.current).toMatchObject({ choosing: false, failed: false, pending: false });
  });

  it('a refused step says so and keeps the choice open', async () => {
    const { send, finish } = held();
    const { result } = renderHook(() => useHandOverController(card, send));
    act(() => result.current.onChoosing(true));
    act(() => result.current.onSend({ intent: 'ask', userId: YARA }));
    await act(async () => finish(false));
    expect(result.current).toMatchObject({ choosing: true, failed: true, pending: false });
  });

  it('a second press while the first is still sent is ignored', async () => {
    const { send, finish } = held();
    const { result } = renderHook(() => useHandOverController({ ...card, step: 'accept' }, send));
    act(() => result.current.onSend({ intent: 'accept' }));
    act(() => result.current.onSend({ intent: 'accept' }));
    expect(send).toHaveBeenCalledOnce();
    await act(async () => finish(true));
  });
});
