// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CompanyOwnerCard, CompanyPlaces, PlacesPreview } from '../domain/company.ts';
import { useCompanyOwnerController } from './useCompanyOwnerController.ts';
import { useCompanyPlacesController } from './useCompanyPlacesController.ts';

// AIV-P2-205: the controllers of the "Places" and "Change the owner" cards. The server actions are the control; these
// only hold what was chosen, send it, and show the answer. Synthetic ids.
vi.mock('../services/company.ts', () => ({
  previewPlacesAction: vi.fn(),
  givePlacesAction: vi.fn(),
  askOwnerChangeAction: vi.fn(),
}));
const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const YARA = '0190d4a2-0000-7000-8000-00000000c002';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const reason = 'Two recruiters join in January';
const has: CompanyPlaces = { used: 4, places: 10, alone: true, tells: true, waiting: null };
const preview: PlacesPreview = { used: 4, from: 10, to: 12, basedOn: 3, amounts: null };

const placesOf = (places: CompanyPlaces | null = has) => {
  const send = {
    preview: vi.fn(async (_input: unknown): Promise<never> => ({ ok: true, value: preview }) as never),
    give: vi.fn(async (_input: unknown): Promise<never> => ({ ok: true, value: 'given' }) as never),
  };
  const hook = renderHook(({ now }) => useCompanyPlacesController(WORKSPACE, now, send), {
    initialProps: { now: places },
  });
  return { ...hook, send };
};
const twelve = async (result: ReturnType<typeof placesOf>['result']) => {
  act(() => result.current.onMore());
  act(() => result.current.onMore());
  act(() => result.current.onReason(reason));
  await act(async () => result.current.onSave());
};

describe('useCompanyPlacesController', () => {
  it('starts on the places the company has and never goes below them', () => {
    const { result } = placesOf();
    expect(result.current).toMatchObject({ members: 10, preview: null, error: null, done: null });
    act(() => result.current.onLess());
    expect(result.current.members).toBe(10);
    act(() => result.current.onMore());
    act(() => result.current.onLess());
    act(() => result.current.onLess());
    expect(result.current.members).toBe(10);
  });

  it('"Save" without a reason asks for one and reads nothing', async () => {
    const { result, send } = placesOf();
    act(() => result.current.onMore());
    await act(async () => result.current.onSave());
    expect(result.current.error).toBe('reason_required');
    expect(send.preview).not.toHaveBeenCalled();
  });

  it('"Save" reads the preview; Confirm sends what the preview showed; a failed confirm closes it and says so', async () => {
    const { result, send, rerender } = placesOf();
    await twelve(result);
    expect(send.preview).toHaveBeenCalledExactlyOnceWith({ workspaceId: WORKSPACE, members: 12 });
    expect(result.current.preview).toEqual(preview);
    expect(send.give).not.toHaveBeenCalled();
    send.give.mockResolvedValueOnce({ ok: false, error: 'failed' } as never);
    await act(async () => expect(await result.current.onConfirm()).toBe(false));
    expect(result.current).toMatchObject({ error: 'failed', done: null, preview: null });
    // Saving again reads the preview again: if the first had gone through after all, its `basedOn` is now refused.
    await act(async () => result.current.onSave());
    expect(send.preview).toHaveBeenCalledTimes(2);
    expect(send.give).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/) }),
    );
    await act(async () => expect(await result.current.onConfirm()).toBe(true));
    expect(send.give).toHaveBeenLastCalledWith({
      workspaceId: WORKSPACE,
      members: 12,
      requestKey: expect.any(String),
      basedOn: 3,
      reason,
    });
    expect(result.current).toMatchObject({ done: 'given', error: null, reason: '', preview: null });
    // The page is read again with the new places: the card shows them and nothing is left to save.
    rerender({ now: { ...has, places: 12 } });
    expect(result.current.members).toBe(12);
  });

  it('an Admin’s save is "waiting", and the number goes back to what the company has', async () => {
    const { result, send } = placesOf({ ...has, alone: false });
    send.give.mockResolvedValueOnce({ ok: true, value: 'waiting' } as never);
    await twelve(result);
    await act(async () => expect(await result.current.onConfirm()).toBe(true));
    expect(result.current).toMatchObject({ done: 'waiting', members: 10 });
  });

  it('a refused preview, or one that could not be read, opens nothing and says why', async () => {
    const { result, send } = placesOf();
    send.preview.mockResolvedValueOnce({ ok: false, error: 'change_pending' } as never);
    await twelve(result);
    expect(result.current).toMatchObject({ preview: null, error: 'change_pending' });
    send.preview.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.onSave());
    expect(result.current).toMatchObject({ preview: null, error: 'failed' });
  });

  it('a second press while the preview is being read is ignored', async () => {
    const { result, send } = placesOf();
    const waiting = Promise.withResolvers<never>();
    send.preview.mockReturnValueOnce(waiting.promise);
    act(() => result.current.onMore());
    act(() => result.current.onReason(reason));
    act(() => result.current.onSave());
    act(() => result.current.onSave());
    expect(result.current.pending).toBe(true);
    await act(async () => waiting.resolve({ ok: true, value: preview } as never));
    expect(send.preview).toHaveBeenCalledTimes(1);
    expect(result.current.pending).toBe(false);
  });
});

describe('useCompanyOwnerController', () => {
  const card: CompanyOwnerCard = {
    admins: [
      { id: YARA, name: 'Yara R' },
      { id: OMAR, name: 'Omar Agency' },
    ],
    waiting: null,
    unavailable: null,
    waitDays: 3,
    asked: false,
    askedFor: null,
  };
  const ownerOf = () => {
    const ask = vi.fn(async (_input: unknown): Promise<never> => ({ ok: true }) as never);
    return {
      ...renderHook(({ now }) => useCompanyOwnerController(WORKSPACE, now, ask), { initialProps: { now: card } }),
      ask,
    };
  };

  it('starts on the first admin, asks nobody without a reason, then asks a second person once', async () => {
    const { result, ask } = ownerOf();
    expect(result.current).toMatchObject({ toUserId: YARA, asked: false, error: null });
    await act(async () => result.current.onAsk());
    expect(result.current.error).toBe('reason_required');
    expect(ask).not.toHaveBeenCalled();
    act(() => result.current.onChoose(OMAR));
    act(() => result.current.onReason('The owner left in November; nobody can hand over.'));
    await act(async () => result.current.onAsk());
    expect(ask).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      toUserId: OMAR,
      reason: 'The owner left in November; nobody can hand over.',
    });
    expect(result.current).toMatchObject({ asked: true, error: null, reason: '' });
  });

  it('a refusal is shown as its word and nothing reads as asked; a chosen admin who is gone falls back to the first', async () => {
    const { result, ask, rerender } = ownerOf();
    act(() => result.current.onChoose(OMAR));
    rerender({ now: { ...card, admins: [{ id: YARA, name: 'Yara R' }] } });
    expect(result.current.toUserId).toBe(YARA);
    act(() => result.current.onReason('The owner left in November; nobody can hand over.'));
    ask.mockResolvedValueOnce({ ok: false, error: 'owner_not_told' } as never);
    await act(async () => result.current.onAsk());
    expect(result.current).toMatchObject({ asked: false, error: 'owner_not_told' });
    ask.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.onAsk());
    expect(result.current).toMatchObject({ asked: false, error: 'failed' });
  });
});
