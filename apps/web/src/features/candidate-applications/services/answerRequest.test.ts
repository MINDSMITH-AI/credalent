import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as actions from './answerRequest.ts';
import { offersLink } from './offersLink.ts';

// AIV-P3-013: what each action lets through to the portal. The portal's own checks and the rows are in
// tests/integration/src/apply.test.ts. Synthetic ids only.
const MINE = '0190d4a2-0000-7000-8000-00000000e001';
const THEIRS = '0190d4a2-0000-7000-8000-00000000e002';
const FILE = '0190d4a2-0000-7000-8000-00000000f001';
const TOKEN = 'a'.repeat(43);
const KEY = { workspaceId: 'w1', requestId: MINE };

const state = vi.hoisted(() => ({ pilot: false, userId: 'sara' as string | null, allowed: true }));
const portal = vi.hoisted(() => ({
  saveAnswers: vi.fn(async (...args: unknown[]) => {
    const onSent = args[4] as ((scope: unknown) => Promise<void>) | undefined;
    await onSent?.({ tx: {}, workspaceId: 'w1', request: {} });
    return 'sent';
  }),
  withToken: vi.fn(async (_key: unknown, work: (scope: unknown) => Promise<unknown>) => ({
    value: await work({
      tx: {},
      workspaceId: 'w1',
      request: { id: '0190d4a2-0000-7000-8000-00000000e002', items: [], candidateId: 'p1', sentAt: new Date(0) },
    }),
  })),
}));
const getMyRequest = vi.hoisted(() => vi.fn());
const confirmMyLinkCode = vi.hoisted(() => vi.fn(async () => 'linked'));
const linkAnsweredRequest = vi.hoisted(() => vi.fn(async (): Promise<string> => 'linked'));
const survivingPersonAsSystem = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'p1'));
vi.mock('@credalent/candidates/composition', () => ({ survivingPersonAsSystem }));
vi.mock('@/server/flags', () => ({
  pilotMode: () => state.pilot,
  candidateSite: () => {
    if (state.pilot) throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => state.userId }));
vi.mock('@/server/candidateApplications', () => ({ getMyRequest, confirmMyLinkCode, linkPorts: () => ({}) }));
vi.mock('@/server/candidateAccounts', () => ({
  identityEmail: async (userId: string) => (userId === 'sara' ? 'sara@example.com' : null),
}));
vi.mock('@/server/portal', () => ({
  getPortal: () => portal,
  getPortalUploads: () => ({ getStatus: async () => 'clean', complete: async () => 'clean' }),
}));
vi.mock('@/features/evidence-portal/services/limit.ts', () => ({ portalAllowed: async () => state.allowed }));
vi.mock('@credalent/candidate-accounts/composition', () => ({ linkAnsweredRequest }));

beforeEach(() => {
  Object.assign(state, { pilot: false, userId: 'sara', allowed: true });
  vi.clearAllMocks();
  linkAnsweredRequest.mockResolvedValue('linked');
  getMyRequest.mockImplementation(async (userId: string, id: string) =>
    userId === 'sara' && id === MINE ? KEY : null,
  );
});

const save = (token: string) => ({ token, answers: [], send: true });
const linking = { ...save(TOKEN), linkConsent: true };
const all = (requestId: string): [string, () => Promise<unknown>][] => [
  ['savePortalAnswers', () => actions.savePortalAnswers(save(requestId))],
  [
    'requestPortalUpload',
    () =>
      actions.requestPortalUpload(requestId, {
        purpose: 'portal',
        fileName: 'a.pdf',
        contentType: 'application/pdf',
        size: 9,
      }),
  ],
  ['completePortalUpload', () => actions.completePortalUpload(requestId, FILE)],
  ['portalUploadStatus', () => actions.portalUploadStatus(requestId, FILE)],
];
const untouched = () => expect([portal.saveAnswers.mock.calls, portal.withToken.mock.calls]).toEqual([[], []]);

describe('answering with the candidate session', () => {
  // SAFETY: mutation check: removed candidateSite() from portalUploadStatus -> this test failed
  it('every action is closed while the candidate site is', async () => {
    state.pilot = true;
    for (const [name, call] of [...all(MINE), ['sendAndLink', () => actions.sendAndLink(linking)] as const])
      await expect(call(), name).rejects.toThrow('NEXT_NOT_FOUND');
    untouched();
  });

  // SAFETY: mutation check: portalUploadStatus used the browser's id as its key instead of mine() -> this test failed
  it("signed out, or with another candidate's request id, no action reaches the portal", async () => {
    for (const [, call] of all(THEIRS)) await call();
    untouched();
    state.userId = null;
    for (const [, call] of all(MINE)) await call();
    expect(await actions.sendAndLink(linking)).toBe('failed');
    untouched();
  });

  it("her own request reaches the portal by the ids her account led to, never the browser's", async () => {
    expect(await actions.savePortalAnswers(save(MINE))).toBe('sent');
    expect(portal.saveAnswers.mock.calls[0]?.[0]).toEqual(KEY);
    expect(await actions.portalUploadStatus(MINE, FILE)).toBe('clean');
    expect(portal.withToken.mock.calls[0]?.[0]).toEqual(KEY);
  });

  it('past the limit, nothing is looked up', async () => {
    state.allowed = false;
    for (const [, call] of all(MINE)) await call();
    expect(getMyRequest).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: parsed sendAndLink's input with saveInput plus an optional linkConsent -> this test failed
  it('sendAndLink needs the ticked consent, and only sends', async () => {
    for (const input of [save(TOKEN), { ...linking, linkConsent: false }, { ...linking, send: false }])
      expect(await actions.sendAndLink(input)).toBe('invalid');
    untouched();
    expect(await actions.sendAndLink(linking)).toBe('sent');
    expect(portal.saveAnswers).toHaveBeenCalledWith(TOKEN, [], true, null, expect.any(Function));
  });
});

describe('AIV-P1-409: linking needs the verified email on file, or the code sent there', () => {
  it('sends in every case, and says when the link waits for a code or could not be offered one', async () => {
    expect(await actions.sendAndLink(linking)).toBe('sent');
    expect(linkAnsweredRequest).toHaveBeenCalledWith(
      {},
      { id: 'sara', verifiedEmail: 'sara@example.com' },
      expect.anything(),
    );
    linkAnsweredRequest.mockResolvedValue('codeSent');
    expect(await actions.sendAndLink(linking)).toBe('linkCode');
    linkAnsweredRequest.mockResolvedValue('refused');
    expect(await actions.sendAndLink(linking)).toBe('linkRefused');
  });

  it('confirms only six digits, for the signed-in candidate, while the site is open', async () => {
    for (const code of ['12345', '1234567', 'abcdef']) expect(await actions.confirmLinkCode({ code })).toBe('invalid');
    expect(await actions.confirmLinkCode({ code: ' 123456 ' })).toBe('linked');
    expect(confirmMyLinkCode).toHaveBeenCalledWith('sara', '123456');
    state.userId = null;
    expect(await actions.confirmLinkCode({ code: '123456' })).toBe('failed');
    state.pilot = true;
    await expect(actions.confirmLinkCode({ code: '123456' })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(confirmMyLinkCode).toHaveBeenCalledTimes(1);
  });
});

describe('offersLink', () => {
  it('asks only a signed-in candidate whose list does not have the request yet', async () => {
    expect(await offersLink(TOKEN)).toBe(true);
    getMyRequest.mockResolvedValue(KEY);
    expect(await offersLink(TOKEN)).toBe(false);
    getMyRequest.mockResolvedValue(null);
    state.userId = null;
    expect(await offersLink(TOKEN)).toBe(false);
  });

  it('never asks for a request sent during a merge that has since been undone', async () => {
    survivingPersonAsSystem.mockResolvedValueOnce(null);
    expect(await offersLink(TOKEN)).toBe(false);
  });

  it('never asks while the candidate site is closed, and the link still opens', async () => {
    state.pilot = true;
    expect(await offersLink(TOKEN)).toBe(false);
    untouched();
  });
});
