/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalibrateCard } from '../domain/calibrate.ts';
import { useCardsController } from './useCardsController.ts';

// AIV-P2-071: the six cards. Synthetic opaque ids only.
const CAL = '0190d4a2-0000-7000-8000-000000007101';
const SARA = '0190d4a2-0000-7000-8000-000000007102';
const RANA = '0190d4a2-0000-7000-8000-000000007103';
const refresh = vi.fn();
const recordView = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const card = (candidateId: string, rank: number): CalibrateCard => ({
  candidateId,
  rank,
  name: null,
  backedScore: 50,
  reason: null,
  view: null,
  text: '',
  others: [],
});
const setup = () => renderHook(() => useCardsController(CAL, [card(SARA, 1), card(RANA, 19)], { recordView }));

beforeEach(() => vi.resetAllMocks());

describe('useCardsController', () => {
  it('Agree saves at once, with no reason, and the page is read again', async () => {
    recordView.mockResolvedValue({ ok: true });
    const { result } = setup();
    await act(async () => result.current.onChoose(SARA, 'agree', true));
    expect(recordView).toHaveBeenCalledExactlyOnceWith({ calibrationId: CAL, candidateId: SARA, view: 'agree' });
    expect(result.current.state(SARA)).toMatchObject({ view: 'agree', status: 'saved' });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('Scenario: Say why I disagree: higher shows the field and takes focus; the reason saves when I leave it', async () => {
    recordView.mockResolvedValue({ ok: true });
    const { result } = setup();
    act(() => result.current.onChoose(RANA, 'higher', true));
    expect(result.current.focus).toEqual({ candidateId: RANA });
    expect(recordView).not.toHaveBeenCalled();
    act(() => result.current.onReason(RANA, '  Product judgement the CV undersells. '));
    await act(async () => result.current.onLeave(RANA));
    expect(recordView).toHaveBeenCalledExactlyOnceWith({
      calibrationId: CAL,
      candidateId: RANA,
      view: 'higher',
      reason: 'Product judgement the CV undersells.',
    });
    // Leaving again with nothing new sends nothing.
    await act(async () => result.current.onLeave(RANA));
    expect(recordView).toHaveBeenCalledOnce();
  });

  it('an arrow key passes over Agree without saving it; leaving the group on Agree saves it', async () => {
    recordView.mockResolvedValue({ ok: true });
    const { result } = setup();
    act(() => result.current.onChoose(SARA, 'agree', false));
    expect(recordView).not.toHaveBeenCalled();
    await act(async () => result.current.onLeave(SARA));
    expect(recordView).toHaveBeenCalledExactlyOnceWith({ calibrationId: CAL, candidateId: SARA, view: 'agree' });
  });

  it('an arrow key does not pull focus into the reason field', () => {
    const { result } = setup();
    act(() => result.current.onChoose(RANA, 'lower', false));
    expect(result.current.focus).toBeNull();
  });

  it('Scenario: leaving higher with no reason says a reason is needed and saves nothing', async () => {
    const { result } = setup();
    act(() => result.current.onChoose(RANA, 'higher', true));
    act(() => result.current.onReason(RANA, '   '));
    await act(async () => result.current.onLeave(RANA));
    expect(result.current.state(RANA).status).toBe('needsReason');
    expect(recordView).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the try/catch around the service call -> the rejected case failed (unhandled rejection)
  it.each([
    ['rejects', () => recordView.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['answers not ok', () => recordView.mockResolvedValue({ ok: false, error: 'failed' })],
  ])('Scenario: Save fails (%s): the choice and the reason stay, and Try again sends them again', async (_, fail) => {
    fail();
    const { result } = setup();
    act(() => result.current.onChoose(RANA, 'higher', true));
    act(() => result.current.onReason(RANA, 'Led the pricing launch.'));
    await act(async () => result.current.onLeave(RANA));
    expect(result.current.state(RANA)).toEqual({ view: 'higher', text: 'Led the pricing launch.', status: 'failed' });
    expect(refresh).not.toHaveBeenCalled();
    recordView.mockResolvedValue({ ok: true });
    await act(async () => result.current.onRetry(RANA));
    expect(recordView).toHaveBeenLastCalledWith({
      calibrationId: CAL,
      candidateId: RANA,
      view: 'higher',
      reason: 'Led the pricing launch.',
    });
    expect(result.current.state(RANA).status).toBe('saved');
  });

  it('two leaves of the same view send it once, and switching direction starts the reason again', async () => {
    const pending = Promise.withResolvers<{ ok: true }>();
    recordView.mockReturnValue(pending.promise);
    const { result } = setup();
    act(() => result.current.onChoose(SARA, 'agree', true));
    act(() => result.current.onLeave(SARA));
    expect(recordView).toHaveBeenCalledOnce();
    await act(async () => pending.resolve({ ok: true }));
    act(() => result.current.onChoose(RANA, 'higher', true));
    act(() => result.current.onReason(RANA, 'Led the pricing launch.'));
    act(() => result.current.onChoose(RANA, 'lower', true));
    expect(result.current.state(RANA)).toMatchObject({ view: 'lower', text: '' });
  });

  it('changing higher to Agree drops the reason', async () => {
    recordView.mockResolvedValue({ ok: true });
    const { result } = setup();
    act(() => result.current.onChoose(RANA, 'higher', true));
    act(() => result.current.onReason(RANA, 'Led the pricing launch.'));
    await act(async () => result.current.onChoose(RANA, 'agree', true));
    expect(result.current.state(RANA)).toMatchObject({ view: 'agree', text: '' });
    expect(recordView).toHaveBeenLastCalledWith({ calibrationId: CAL, candidateId: RANA, view: 'agree' });
  });
});
