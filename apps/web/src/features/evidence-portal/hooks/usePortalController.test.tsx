// @vitest-environment jsdom
import type { PortalView } from '@credalent/evidence';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type * as actions from '../services/portal.ts';
import { usePortalController } from './usePortalController.ts';

vi.mock('@/features/files', () => ({ uploadDefaults: {}, uploadFile: vi.fn() }));

// AIV-P1-187: the GitHub login field on the upload page. Synthetic logins only.
const TOKEN = 'a'.repeat(43);
const page: PortalView = {
  jobTitle: 'QA Automation Engineer',
  candidateName: 'Maria Santos',
  items: [],
  answers: [],
  answered: false,
  confirmLogin: true,
  login: null,
};
const services = () => {
  const savePortalAnswers = vi.fn(async () => 'saved' as const);
  return { savePortalAnswers } as unknown as typeof actions & { savePortalAnswers: typeof savePortalAnswers };
};

describe('usePortalController: the GitHub login', () => {
  // SAFETY: mutation check: removed the isGitHubLogin guard from submit in usePortalController -> this test failed (the refused login was sent)
  it.each(['-maria', 'maria--santos', 'https://github.com/maria-credalent-example'])(
    'a login GitHub would refuse (%j) is flagged and nothing is saved',
    async (login) => {
      const s = services();
      const { result } = renderHook(() => usePortalController(TOKEN, page, { services: s }));
      act(() => result.current.onLogin(login));
      await act(async () => result.current.onSend());
      expect(result.current.loginError).toBe(true);
      expect(s.savePortalAnswers).not.toHaveBeenCalled();
    },
  );

  it('a login she confirms is sent as typed; the server keeps it lower-cased', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, page, { services: s }));
    act(() => result.current.onLogin('Maria-Credalent-Example'));
    await act(async () => result.current.onSave());
    expect(result.current.loginError).toBe(false);
    expect(s.savePortalAnswers).toHaveBeenCalledWith({
      token: TOKEN,
      answers: [],
      send: false,
      login: 'Maria-Credalent-Example',
    });
  });
});

// AIV-P3-013: a signed-in candidate on an emailed link.
const linking = () => {
  const s = services();
  const sendAndLink = vi.fn(async () => 'sent' as const);
  const plain = { ...page, confirmLogin: false };
  return { s, sendAndLink, ...renderHook(() => usePortalController(TOKEN, plain, { services: s, sendAndLink })) };
};

describe('usePortalController: linking the account', () => {
  // SAFETY: mutation check: chose sendAndLink without linkConsent in submit -> this test failed
  it('Scenario: Answering without consent links nothing: it goes as a guest token upload', async () => {
    const { s, sendAndLink, result } = linking();
    expect(result.current.linkConsent).toBe(false);
    await act(async () => result.current.onSend());
    expect(sendAndLink).not.toHaveBeenCalled();
    expect(s.savePortalAnswers).toHaveBeenCalledOnce();
  });

  it('links on sending with the box ticked, never on "Save and finish later"', async () => {
    const { s, sendAndLink, result } = linking();
    act(() => result.current.onLinkConsent(true));
    await act(async () => result.current.onSave());
    expect([sendAndLink.mock.calls.length, s.savePortalAnswers.mock.calls.length]).toEqual([0, 1]);
    await act(async () => result.current.onSend());
    expect([sendAndLink.mock.calls.length, s.savePortalAnswers.mock.calls.length]).toEqual([1, 1]);
  });

  it('a guest is not asked', () => {
    const { result } = renderHook(() => usePortalController(TOKEN, page, { services: services() }));
    expect(result.current.linkConsent).toBeNull();
  });
});
