// @vitest-environment jsdom
import type { PortalView } from '@credalent/evidence';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadFile } from '@/features/files';
import type * as actions from '../services/portal.ts';
import { usePortalController } from './usePortalController.ts';

vi.mock('@/features/files', () => ({ uploadDefaults: {}, uploadFile: vi.fn() }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

// AIV-P1-187: the GitHub login field on the upload page. Synthetic logins only.
const TOKEN = 'a'.repeat(43);
const page: PortalView = {
  jobTitle: 'QA Automation Engineer',
  candidateName: 'Maria Santos',
  items: [],
  answers: [],
  answered: false,
  confirmLogin: true,
  questions: [],
  questionAnswers: [],
  facts: [],
  login: null,
};
const services = () => {
  const savePortalAnswers = vi.fn(async () => 'saved' as const);
  return { savePortalAnswers } as unknown as typeof actions & { savePortalAnswers: typeof savePortalAnswers };
};

// A hook left mounted would keep its leave guard on the window.
afterEach(cleanup);

it('saves the draft without a login before requesting sign-in', async () => {
  const s = services();
  const prove = vi.fn(async () => 'unavailable' as const);
  const { result } = renderHook(() => usePortalController(TOKEN, page, { services: s, prove }));
  await act(async () => result.current.onProve());
  expect(s.savePortalAnswers).toHaveBeenCalledWith({ token: TOKEN, answers: [], questions: [], send: false });
  expect(s.savePortalAnswers).toHaveBeenCalledBefore(prove);
  expect(prove).toHaveBeenCalledWith(TOKEN);
  expect(result.current.proofMessage).toBe('unavailable');
});

it('a sign-in that cannot start shows as failed, and can be tried again', async () => {
  const prove = vi.fn(async (): Promise<'unavailable'> => Promise.reject(new Error('offline')));
  const { result } = renderHook(() => usePortalController(TOKEN, page, { services: services(), prove }));
  await act(async () => result.current.onProve());
  expect(result.current.phase).toBe('failed');
  await act(async () => result.current.onProve());
  expect(prove).toHaveBeenCalledTimes(2);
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

// AIV-P2-165: a send with something missing names each part at its field before anything is sent.
describe('usePortalController: what is missing at a send', () => {
  const C1 = '0190d4a2-0000-7000-8000-0000000c0e01';
  const asking: PortalView = {
    ...page,
    confirmLogin: false,
    items: [
      {
        competencyId: C1,
        itemId: 'i1',
        names: ['Cost'],
        claim: 'Cut cost.',
        listedProfile: false,
        ask: false,
        link: false,
      },
    ],
    questions: [
      {
        id: 'q1',
        type: 'short_text',
        label: 'Which Gulf Arabic dialects have you evaluated?',
        help: null,
        required: true,
        options: [],
        competencyId: null,
        task: null,
        minutes: null,
        aiPolicy: null,
        competencyName: null,
      },
    ],
  };

  // SAFETY: mutation check: skipped the `missingOf` check in submit -> this test failed (the send went to the server)
  it('marks nothing until a send; then the empty item and the required question, cleared as each is given', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, asking, { services: s }));
    expect(result.current.missing).toEqual({ items: [], questions: [] });
    await act(async () => result.current.onSend());
    expect(result.current.phase).toBe('incomplete');
    expect(result.current.missing).toEqual({ items: [C1], questions: ['q1'] });
    expect(s.savePortalAnswers).not.toHaveBeenCalled();
    act(() => result.current.onInterview(C1, true));
    expect(result.current.missing).toEqual({ items: [], questions: ['q1'] });
    await act(async () => result.current.onSend());
    expect(result.current.phase).toBe('questionsMissing');
    act(() => result.current.onQuestion('q1', { text: 'Gulf' }));
    await act(async () => result.current.onSend());
    expect(result.current.missing).toEqual({ items: [], questions: [] });
    expect(s.savePortalAnswers).toHaveBeenCalledOnce();
  });

  it('"Save and finish later" marks nothing', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, asking, { services: s }));
    await act(async () => result.current.onSave());
    expect(result.current.missing).toEqual({ items: [], questions: [] });
    expect(s.savePortalAnswers).toHaveBeenCalledOnce();
  });
});

// AIV-P2-163: the request form's "Practical facts" block.
describe('usePortalController: the practical facts block', () => {
  const asked = { ...page, confirmLogin: false, facts: ['notice' as const] };

  it('sends the facts only with "Send to the hiring team", never with "Save and finish later"', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, asked, { services: s }));
    act(() => result.current.onFacts({ ...result.current.facts, noticeDays: '30' }));
    await act(async () => result.current.onSave());
    expect(s.savePortalAnswers).toHaveBeenLastCalledWith({ token: TOKEN, answers: [], questions: [], send: false });
    await act(async () => result.current.onSend());
    expect(s.savePortalAnswers).toHaveBeenLastCalledWith(
      expect.objectContaining({ send: true, facts: expect.objectContaining({ noticeDays: 30 }) }),
    );
  });

  it('a fact breaking its rule is named at its field and nothing is sent', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, asked, { services: s }));
    act(() => result.current.onFacts({ ...result.current.facts, noticeDays: '200' }));
    await act(async () => result.current.onSend());
    expect(result.current.phase).toBe('factsInvalid');
    expect(result.current.factsErrors).toEqual({ noticeDays: 'applicationFacts.notice.range' });
    expect(s.savePortalAnswers).not.toHaveBeenCalled();
  });

  it('a request with no block sends no facts', async () => {
    const s = services();
    const { result } = renderHook(() => usePortalController(TOKEN, { ...page, confirmLogin: false }, { services: s }));
    await act(async () => result.current.onSend());
    expect(s.savePortalAnswers).toHaveBeenLastCalledWith({ token: TOKEN, answers: [], questions: [], send: true });
  });
});

const withForm = (result: { current: { formRef: { current: HTMLFormElement | null } } }) => {
  const form = document.createElement('form');
  form.innerHTML = '<input id="ok" /><input id="bad" aria-invalid="true" />';
  document.body.append(form);
  (result.current.formRef as { current: HTMLFormElement | null }).current = form;
  return form;
};
// AIV-P2-165 (WCAG 2.2 3.3.1): a refused send moves focus to the first marked field, including a practical fact.
describe('usePortalController: focus after a refused send', () => {
  // SAFETY: mutation check: removed the setFocusTick call in the factsInvalid branch -> "a fact breaking its rule" failed
  it.each([
    ['an item left empty', { ...page, confirmLogin: false, facts: [] as PortalView['facts'] }, undefined],
    ['a fact breaking its rule', { ...page, confirmLogin: false, facts: ['notice' as const] }, '200'],
  ])('%s: focus goes to the first invalid field', async (_name, view, noticeDays) => {
    const items =
      view.facts.length > 0
        ? []
        : [
            {
              competencyId: 'c1',
              itemId: 'i1',
              names: ['X'],
              claim: 'c',
              listedProfile: false,
              ask: false,
              link: false,
            },
          ];
    const { result } = renderHook(() =>
      usePortalController(TOKEN, { ...view, items } as PortalView, { services: services() }),
    );
    const form = withForm(result);
    if (noticeDays) act(() => result.current.onFacts({ ...result.current.facts, noticeDays }));
    await act(async () => result.current.onSend());
    expect(document.activeElement?.id).toBe('bad');
    form.remove();
  });
});

/** Whether a reload or a closed tab would get the browser's prompt. */
const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

// AIV-P1-777: the browser's prompt and the in-app click both ask, only while something is not saved.
describe('usePortalController: leaving with unsent work', () => {
  const C1 = '0190d4a2-0000-7000-8000-0000000c0001';
  const asks: PortalView = {
    ...page,
    confirmLogin: false,
    items: [{ competencyId: C1, claim: 'I built it.', names: ['Testing'] }] as PortalView['items'],
  };
  const open = (view = asks, token: string | null = TOKEN) =>
    renderHook(() => usePortalController(token, view, { services: services() }));

  it('an untouched page, saved answers included, leaves silently', () => {
    open({ ...asks, answers: [{ competencyId: C1, link: null, fileId: null, interview: true, note: 'Kept.' }] });
    expect(warns()).toBe(false);
  });

  // SAFETY: mutation check: passed `false` to useLeaveGuard -> this test and the three below failed
  it('a note or a tick warns, and no longer once saved', async () => {
    const { result } = open();
    act(() => result.current.onNote(C1, 'Synthetic note'));
    expect(warns()).toBe(true);
    await act(async () => result.current.onSave());
    expect(warns()).toBe(false);
    act(() => result.current.onInterview(C1, true));
    expect(warns()).toBe(true);
  });

  it('an upload in progress warns, and so does its file until saved', async () => {
    let settle: ((next: { phase: 'done'; fileId: string }) => void) | undefined;
    vi.mocked(uploadFile).mockImplementation(async (_purpose, _file, onState) => {
      onState({ phase: 'uploading', percent: 10 });
      settle = onState;
    });
    const { result } = open();
    act(() => result.current.onFile(C1, new File(['x'], 'synthetic.pdf')));
    expect(warns()).toBe(true);
    act(() => settle?.({ phase: 'done', fileId: 'f1' }));
    expect(warns()).toBe(true);
    await act(async () => result.current.onSave());
    expect(warns()).toBe(false);
  });

  it('practical facts stay unsent after "Save and finish later"', async () => {
    const { result } = open({ ...asks, facts: ['notice'] });
    act(() => result.current.onFacts({ ...result.current.facts, noticeDays: '30' }));
    await act(async () => result.current.onSave());
    expect(warns()).toBe(true);
  });

  it('nothing warns once sent', async () => {
    const sent = renderHook(() => {
      const s = services();
      s.savePortalAnswers.mockResolvedValue('sent' as never);
      return usePortalController(TOKEN, asks, { services: s });
    });
    act(() => sent.result.current.onNote(C1, 'Synthetic note'));
    await act(async () => sent.result.current.onSend());
    expect(sent.result.current.phase).toBe('sent');
    expect(warns()).toBe(false);
  });

  it('a click to another page asks first: keep stays, discard goes', () => {
    const { result } = open();
    act(() => result.current.onNote(C1, 'Synthetic note'));
    const link = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/elsewhere' }));
    act(() => void link.click());
    expect(result.current.guard.asking).toBe(true);
    act(() => result.current.guard.onKeepEditing());
    expect([result.current.guard.asking, push.mock.calls.length]).toEqual([false, 0]);
    act(() => void link.click());
    act(() => result.current.guard.onDiscard());
    expect(push).toHaveBeenCalledWith('/elsewhere');
    link.remove();
  });

  it('a recruiter’s preview never warns', () => {
    const { result } = open(asks, null);
    act(() => result.current.onNote(C1, 'Synthetic note'));
    expect(warns()).toBe(false);
  });
});
