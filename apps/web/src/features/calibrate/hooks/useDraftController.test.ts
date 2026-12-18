/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Draft } from '../domain/draft.ts';
import { useDraftController } from './useDraftController.ts';

// AIV-P2-142: "Calibrate with AI" with mocked services. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-8000-000000007100';
const CAL = '0190d4a2-0000-7000-8000-000000007101';
const SARA = '0190d4a2-0000-7000-8000-000000007102';
const RANA = '0190d4a2-0000-7000-8000-000000007103';
const refresh = vi.fn();
const draftViews = vi.fn();
const confirmViews = vi.fn();
const onConfirmed = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const draft = (view: Draft['view'], reason: string | null): Draft => ({
  view,
  reason,
  citations: [{ itemId: 'item-1', label: 'CV', quote: 'Led the decision' }],
  seal: `seal-${view}`,
});
const setup = () => renderHook(() => useDraftController(JOB, CAL, onConfirmed, { draftViews, confirmViews }));
const opened = async () => {
  draftViews.mockResolvedValue({
    status: 'drafted',
    calibrationId: 'cal',
    drafts: [
      { candidateId: SARA, draft: draft('agree', null) },
      { candidateId: RANA, draft: null },
    ],
  });
  const hook = setup();
  await act(async () => hook.result.current.onDraft());
  return hook;
};

beforeEach(() => vi.resetAllMocks());

describe('useDraftController', () => {
  it('drafting opens the preview with each card prefilled; nothing is stored', async () => {
    const { result } = await opened();
    expect(draftViews).toHaveBeenCalledExactlyOnceWith(JOB);
    expect(result.current.status).toBe('open');
    expect(result.current.cards.map((c) => [c.view, c.draft?.seal ?? null])).toEqual([
      ['agree', 'seal-agree'],
      [null, null],
    ]);
    expect(confirmViews).not.toHaveBeenCalled();
  });

  it('Scenario: Discard stores nothing and leaves the page as it was', async () => {
    const { result } = await opened();
    act(() => result.current.onDiscard());
    expect([result.current.status, result.current.cards]).toEqual(['idle', []]);
    expect(confirmViews).not.toHaveBeenCalled();
  });

  it('Scenario: The whole task fails: failed, and no preview', async () => {
    draftViews.mockResolvedValue({ status: 'failed' });
    const { result } = setup();
    await act(async () => result.current.onDraft());
    expect(result.current.status).toBe('failed');
  });

  it('Confirm all sends each view with its seal in one save, then the cards and the page follow', async () => {
    confirmViews.mockResolvedValue({ ok: true });
    const { result } = await opened();
    act(() => result.current.onEdit(RANA));
    act(() => result.current.onChoose(RANA, 'higher'));
    act(() => result.current.onReason(RANA, ' Led a product decision. '));
    await act(async () => result.current.onConfirm());
    const sent = [
      { calibrationId: CAL, candidateId: SARA, view: 'agree', draft: 'seal-agree' },
      { calibrationId: CAL, candidateId: RANA, view: 'higher', reason: 'Led a product decision.' },
    ];
    expect(confirmViews).toHaveBeenCalledExactlyOnceWith(sent);
    expect(onConfirmed).toHaveBeenCalledWith(sent);
    expect([result.current.status, refresh.mock.calls.length]).toEqual(['idle', 1]);
  });

  it('a failed confirm rejects, so the preview says nothing changed, and keeps the drafts', async () => {
    confirmViews.mockResolvedValue({ ok: false, error: 'failed' });
    const { result } = await opened();
    await act(async () => expect(result.current.onConfirm()).rejects.toThrow());
    expect([result.current.status, result.current.cards.length, onConfirmed.mock.calls.length]).toEqual(['open', 2, 0]);
  });

  it('leaving a draft out drops its seal; switching direction clears the reason', async () => {
    const { result } = await opened();
    act(() => result.current.onLeaveOut(SARA));
    expect(result.current.cards[0]).toMatchObject({ draft: null, view: null });
    act(() => result.current.onChoose(RANA, 'higher'));
    act(() => result.current.onReason(RANA, 'x'));
    act(() => result.current.onChoose(RANA, 'lower'));
    expect(result.current.cards[1]).toMatchObject({ view: 'lower', text: '' });
    expect(result.current.confirmable).toBe(false);
  });

  it('on Ranking (no calibration yet) "Confirm all" stores against the id the draft started', async () => {
    draftViews.mockResolvedValue({
      status: 'drafted',
      calibrationId: 'started',
      drafts: [{ candidateId: SARA, draft: draft('agree', null) }],
    });
    confirmViews.mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useDraftController(JOB, '', onConfirmed, { draftViews, confirmViews }));
    await act(async () => result.current.onDraft());
    await act(async () => result.current.onConfirm());
    expect(confirmViews).toHaveBeenCalledWith([
      expect.objectContaining({ calibrationId: 'started', candidateId: SARA }),
    ]);
  });

  it('drops a draft for someone the page cannot show: it is never confirmed unseen', async () => {
    draftViews.mockResolvedValue({
      status: 'drafted',
      calibrationId: 'cal',
      drafts: [
        { candidateId: SARA, draft: draft('agree', null) },
        { candidateId: RANA, draft: draft('agree', null) },
      ],
    });
    const { result } = renderHook(() =>
      useDraftController(JOB, CAL, onConfirmed, { draftViews, confirmViews }, (id) => id === SARA),
    );
    await act(async () => result.current.onDraft());
    expect(result.current.cards.map((c) => c.candidateId)).toEqual([SARA]);
  });
});
