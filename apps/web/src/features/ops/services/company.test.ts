import { SubscriptionError } from '@credalent/billing';
import { WorkspaceError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askOwnerChangeAction, givePlacesAction, previewPlacesAction } from './company.ts';

// AIV-P2-205: the actions of the "Places" and "Change the owner" cards, called directly. Synthetic ids. What each
// change does is server/operator.test.ts and tests/integration/src/company-places.test.ts, company-owner-change.test.ts.
const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const YARA = '0190d4a2-0000-7000-8000-00000000c002';
const KEY = '0190d4a2-0000-7000-8000-00000000c003';
const reason = 'Two recruiters join in January';
const operator = vi.fn(async (_action: string) => ({ userId: 'pia' }));
const server = vi.hoisted(() => ({
  previewMorePlaces: vi.fn(async (_workspaceId: string, _members: number): Promise<unknown> => ({ to: 12 })),
  giveMorePlaces: vi.fn(async (_input: unknown): Promise<unknown> => undefined),
  changeCompanyOwner: vi.fn(async (_input: unknown): Promise<unknown> => 'waiting'),
}));
const warn = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/operator', () => ({ platformOperator: (action: string) => operator(action), ...server }));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const places = { workspaceId: WORKSPACE, members: 12, requestKey: KEY, basedOn: 0, reason };
const owner = { workspaceId: WORKSPACE, toUserId: YARA, reason };

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'pia' });
});

describe('Scenario: An operator Owner adds places, and an Admin needs a second person', () => {
  it('the preview and the save ask for the right to give places and send only what the card may', async () => {
    expect(await previewPlacesAction({ workspaceId: WORKSPACE, members: 12, amountMinor: 1 })).toEqual({
      ok: true,
      value: { to: 12 },
    });
    expect(await givePlacesAction({ ...places, planId: 'p', effectiveOn: '2026-12-01' })).toEqual({
      ok: true,
      value: 'given',
    });
    expect(operator.mock.calls).toEqual([['places.give'], ['places.give']]);
    expect(server.previewMorePlaces).toHaveBeenCalledExactlyOnceWith(WORKSPACE, 12);
    expect(server.giveMorePlaces).toHaveBeenCalledExactlyOnceWith(places);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith('/ops', 'layout');
  });

  it('an Admin’s save answers "waiting": nothing was given', async () => {
    server.giveMorePlaces.mockResolvedValueOnce('waiting');
    expect(await givePlacesAction(places)).toEqual({ ok: true, value: 'waiting' });
  });

  it('the subscription’s refusal comes back as its word, with the places in use; anything else is "failed"', async () => {
    server.previewMorePlaces.mockRejectedValueOnce(new SubscriptionError('seats_in_use', undefined, 14));
    expect(await previewPlacesAction({ workspaceId: WORKSPACE, members: 12 })).toEqual({
      ok: false,
      error: 'seats_in_use',
      seats: 14,
    });
    server.giveMorePlaces.mockRejectedValueOnce(new SubscriptionError('changed'));
    expect(await givePlacesAction(places)).toMatchObject({ ok: false, error: 'changed' });
    server.giveMorePlaces.mockRejectedValueOnce(new Error(`could not write to ayesha.perera@example.com: ${reason}`));
    expect(await givePlacesAction(places)).toEqual({ ok: false, error: 'failed' });
    // The log names the kind of error only, never its text.
    expect(warn).toHaveBeenCalledExactlyOnceWith({ area: 'ops', 'error.type': 'Error' }, 'company change failed');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('input the card could not have sent is refused before anything is read', async () => {
    expect(await previewPlacesAction({ workspaceId: 'meridian', members: 12 })).toMatchObject({ ok: false });
    expect(await givePlacesAction({ ...places, reason: 'More' })).toEqual({ ok: false, error: 'reason_required' });
    expect(await givePlacesAction({ ...places, members: 12.5 })).toMatchObject({ ok: false });
    expect(server.previewMorePlaces).not.toHaveBeenCalled();
    expect(server.giveMorePlaces).not.toHaveBeenCalled();
  });
});

describe('Scenario: Change the owner', () => {
  it('asks for the right to change a company’s owner, then only asks a second person', async () => {
    expect(await askOwnerChangeAction({ ...owner, askedBy: 'x', agreedBy: 'y' })).toEqual({ ok: true });
    expect(operator.mock.calls).toEqual([['company.owner']]);
    expect(server.changeCompanyOwner).toHaveBeenCalledExactlyOnceWith(owner);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith('/ops', 'layout');
  });

  it.each([
    'owner_not_told',
    'not_admin',
    'no_owner',
    'status_conflict',
    'undo_open',
    'owner_change_waiting',
    'not_found',
  ] as const)('the workspace’s refusal %s comes back as its word', async (code) => {
    server.changeCompanyOwner.mockRejectedValueOnce(new WorkspaceError(code));
    expect(await askOwnerChangeAction(owner)).toEqual({ ok: false, error: code });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('another refusal or a failure is "failed", and a short reason is refused before anything is asked', async () => {
    server.changeCompanyOwner.mockRejectedValueOnce(new WorkspaceError('forbidden'));
    expect(await askOwnerChangeAction(owner)).toEqual({ ok: false, error: 'failed' });
    expect(await askOwnerChangeAction({ ...owner, reason: ' left ' })).toEqual({ ok: false, error: 'reason_required' });
    expect(server.changeCompanyOwner).toHaveBeenCalledTimes(1);
  });
});

describe('Scenario Outline: Refused', () => {
  // SAFETY: mutation check: removed `await platformOperator(…)` from each of the three actions -> this test failed for that action
  it('a Sales or Support operator, or a company member, gets 403 from every action and nothing is read or changed', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(previewPlacesAction({ workspaceId: WORKSPACE, members: 12 })).rejects.toThrow('403');
    await expect(givePlacesAction(places)).rejects.toThrow('403');
    await expect(askOwnerChangeAction(owner)).rejects.toThrow('403');
    for (const call of Object.values(server)) expect(call).not.toHaveBeenCalled();
  });

  it('a 403 or 404 from the server check is passed on, not answered as a failure', async () => {
    server.giveMorePlaces.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;404'));
    await expect(givePlacesAction(places)).rejects.toThrow('404');
    server.changeCompanyOwner.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(askOwnerChangeAction(owner)).rejects.toThrow('403');
  });
});
