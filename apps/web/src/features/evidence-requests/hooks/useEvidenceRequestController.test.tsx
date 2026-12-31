/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  whatsAppUrl,
  type DraftPreview,
  type OpenOutcome,
  type PrepareOutcome,
  type ReissueOutcome,
  type SendOutcome,
} from '../domain/request.ts';
import { useEvidenceRequestController } from './useEvidenceRequestController.ts';

// AIV-P1-038: opening, editing and cancelling the evidence request preview. Server actions are stubbed; synthetic cast.
vi.mock('../services/evidenceRequest.ts', () => ({}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider {...intl}>{children}</IntlProvider>;

const draft = (over: Partial<DraftPreview> = {}): DraftPreview => ({
  requestId: 'r1',
  confirmLogin: false,
  saved: null,
  claims: ['Cut the cost per request by 40%.'],
  asks: [],
  links: [],
  drafted: { phrases: ['the cost-per-request reduction'], examples: ['a dashboard export', 'a document'] },
  listedProfile: false,
  ...over,
});
const ready = (over?: Partial<DraftPreview>): OpenOutcome => ({ status: 'ready', draft: draft(over) });
const SARA = [{ candidateId: 'sara', name: 'Sara Al Qahtani' }];

const policy = { afterDays: 2, maxCount: 2 };

function setup(
  open: (input: { candidateId: string }) => Promise<OpenOutcome>,
  save = vi.fn(async () => ({ ok: true })),
  send = vi.fn(async (): Promise<SendOutcome> => ({ status: 'sent', count: 1 })),
) {
  const openEvidenceRequest = vi.fn(open);
  const { result } = renderHook(
    () =>
      useEvidenceRequestController({ jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy }, {
        openEvidenceRequest,
        saveEvidenceRequestMessage: save,
        sendEvidenceRequests: send,
      } as never),
    { wrapper },
  );
  return { result, openEvidenceRequest, save, send };
}

const linkServices = () => ({
  openEvidenceRequest: vi.fn(async (): Promise<OpenOutcome> => ready()),
  saveEvidenceRequestMessage: vi.fn(),
  sendEvidenceRequests: vi.fn(async (): Promise<SendOutcome> => ({ status: 'sent', count: 1 })),
  prepareEvidenceRequestLink: vi.fn(async (): Promise<PrepareOutcome> => ({
    status: 'prepared',
    path: '/r/tok_abc',
    token: 'tok_abc',
  })),
  reissueEvidenceRequestLink: vi.fn(async (): Promise<ReissueOutcome> => ({ status: 'linked', path: '/r/tok_new' })),
  absoluteUrl: (path: string) => `https://credalent.example${path}`,
  copyText: vi.fn(async (_text: string) => undefined),
});
const TEXT =
  'You have been asked for a few details about your job application. Open your private link: https://credalent.example/r/tok_abc\n\nCredalent uses AI to summarise evidence for the recruiter. A person makes every decision. Your recruiter may review this summary in ChatGPT or Claude.';

describe('useEvidenceRequestController', () => {
  // SAFETY: mutation check: left skillId out of the call in useRequestOpening -> this test failed (a general draft was asked for)
  it('asks for the one thing it was opened on: a skill, a competency or a link, by its id', async () => {
    for (const one of [{ skillId: 'platform:retrieval' }, { competencyId: 'c1' }, { linkSourceId: 's1' }]) {
      const { result, openEvidenceRequest } = setup(async () => ready());
      await act(() => result.current.onOpen([{ candidateId: 'sara', name: 'Sara Al Qahtani', ...one }]));
      expect(openEvidenceRequest).toHaveBeenCalledExactlyOnceWith({ candidateId: 'sara', jobId: 'job', ...one });
    }
  });

  it('opens the drafted message, saves only a changed field, and labels who wrote it', async () => {
    const { result, save } = setup(async () => ready());
    await act(() => result.current.onOpen(SARA));
    expect(result.current.status).toBe('ready');
    const [sara] = result.current.people;
    expect(sara?.source).toBe('model');
    expect(sara?.message).toMatch(/^Hi Sara,\n\n[\s\S]*\(1\) the cost-per-request reduction\nFor example/);
    await act(() => result.current.onMessageBlur('r1'));
    expect(save).not.toHaveBeenCalled();
    act(() => result.current.onMessageChange('r1', '  '));
    await act(() => result.current.onMessageBlur('r1'));
    expect(save).not.toHaveBeenCalled();
    act(() => result.current.onMessageChange('r1', 'Hi Sara, a shorter note.'));
    await act(() => result.current.onMessageBlur('r1'));
    expect(save).toHaveBeenCalledWith({ requestId: 'r1', message: 'Hi Sara, a shorter note.' });
    expect(result.current.saved).toBe(true);
  });

  it('AIV-P1-286: one candidate with no email on file previews the copied link, though sending is on', async () => {
    const { result } = setup(async () => ready({ noEmail: true }));
    await act(() => result.current.onOpen(SARA));
    expect(result.current.canSend).toBe(false);
    const other = setup(async () => ready());
    await act(() => other.result.current.onOpen(SARA));
    expect(other.result.current.canSend).toBe(true);
  });

  it('AIV-P1-036: several selected open one preview of every ready draft, sent together in one call', async () => {
    const { result, openEvidenceRequest, send } = setup(async ({ candidateId }) =>
      candidateId === 'omar' ? { status: 'nothing' } : ready({ requestId: `r-${candidateId}` }),
    );
    await act(() =>
      result.current.onOpen([
        { candidateId: 'sara', name: 'Sara Al Qahtani' },
        { candidateId: 'arjun', name: 'Arjun Menon' },
        { candidateId: 'huda', name: 'Huda Al Mansoori' },
        { candidateId: 'omar', name: 'Omar Al Suwaidi' },
      ]),
    );
    expect(openEvidenceRequest).toHaveBeenCalledTimes(4);
    expect(result.current.status).toBe('ready');
    // Omar has nothing to ask for, so he is left out, and named with why; each message greets its own person.
    expect(result.current.skipped).toEqual([{ name: 'Omar Al Suwaidi', outcome: 'nothing' }]);
    expect(result.current.people.map((p) => [p.requestId, p.name, p.message.split('\n')[0]])).toEqual([
      ['r-sara', 'Sara Al Qahtani', 'Hi Sara,'],
      ['r-arjun', 'Arjun Menon', 'Hi Arjun,'],
      ['r-huda', 'Huda Al Mansoori', 'Hi Huda,'],
    ]);
    // Opening sends nothing: only the preview's confirm does.
    expect(send).not.toHaveBeenCalled();
    await act(() => result.current.onSend());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      requests: ['r-sara', 'r-arjun', 'r-huda'].map((requestId) => expect.objectContaining({ requestId })),
      followUp: true,
      reason: 'More evidence is needed for this assessment.',
    });

    const none = setup(async () => ({ status: 'nothing' }));
    await act(() => none.result.current.onOpen([...SARA, { candidateId: 'omar', name: 'Omar Al Suwaidi' }]));
    expect(none.result.current.status).toBe('nothing');
  });

  it('a saved edit reopens as "saved", a template as "template"', async () => {
    const saved = setup(async () => ready({ saved: 'Hi Sara,' }));
    await act(() => saved.result.current.onOpen(SARA));
    expect(saved.result.current.people[0]?.source).toBe('saved');
    const template = setup(async () => ready({ drafted: null }));
    await act(() => template.result.current.onOpen(SARA));
    expect(template.result.current.people[0]?.source).toBe('template');
  });

  it('a draft that arrives after Cancel is dropped; a second press while drafting asks nothing', async () => {
    const pending = Promise.withResolvers<OpenOutcome>();
    const { result, openEvidenceRequest } = setup(() => pending.promise);
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = result.current.onOpen(SARA);
    });
    await act(() => result.current.onOpen(SARA));
    expect(openEvidenceRequest).toHaveBeenCalledTimes(1);
    act(() => result.current.onCancel());
    await act(async () => {
      pending.resolve(ready());
      await opening;
    });
    expect(result.current.status).toBe('idle');
  });

  it('a failed action is "failed" on open and "could not be saved" on save, never a stuck preview', async () => {
    const failing = setup(async () => Promise.reject(new Error('offline')));
    await act(() => failing.result.current.onOpen(SARA));
    expect(failing.result.current.status).toBe('failed');
    const { result } = setup(
      async () => ready(),
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    await act(() => result.current.onOpen(SARA));
    act(() => result.current.onMessageChange('r1', 'Hi Sara, edited.'));
    await act(() => result.current.onMessageBlur('r1'));
    await waitFor(() => expect(result.current.saved).toBe(false));
  });

  it('Send sends the message as shown and the follow-up choice, then shows it sent; a refusal says why', async () => {
    const { result, send } = setup(async () => ready());
    await act(() => result.current.onOpen(SARA));
    act(() => result.current.onMessageChange('r1', 'Hi Sara, the dashboard please.'));
    act(() => result.current.onFollowUpChange(false));
    // AIV-P1-517: the reason goes with the send, as the audit note.
    act(() => result.current.onReasonChange('Missing backlog evidence'));
    await act(() => result.current.onSend());
    expect(send).toHaveBeenCalledWith({
      requests: [{ requestId: 'r1', message: 'Hi Sara, the dashboard please.' }],
      followUp: false,
      reason: 'Missing backlog evidence',
    });
    expect(result.current.status).toBe('sent');
    // AIV-P1-210: the listed-profile item, kept unless the person leaves it out, and then sent without it.
    const listed = setup(async () => ready({ listedProfile: true }));
    await act(() => listed.result.current.onOpen(SARA));
    expect(listed.result.current.people[0]?.listedProfile).toBe(true);
    act(() => listed.result.current.onListedProfileChange('r1', false));
    await act(() => listed.result.current.onSend());
    expect(listed.send).toHaveBeenCalledWith({
      requests: [expect.objectContaining({ requestId: 'r1', withoutListedProfile: true })],
      followUp: true,
      reason: 'More evidence is needed for this assessment.',
    });
    const refused = setup(
      async () => ready(),
      undefined,
      vi.fn(async (): Promise<SendOutcome> => ({ status: 'noEmail', requestId: 'not-shown' })),
    );
    await act(() => refused.result.current.onOpen(SARA));
    await act(() => expect(refused.result.current.onSend()).rejects.toThrow('noEmail'));
    expect(refused.result.current.sendError).toBe('noEmail');
    expect(refused.result.current.refusedName).toBeNull();
    expect(refused.result.current.status).toBe('ready');
  });

  it('Scenario: A refused bulk send names the person with no email, from the people shown (AIV-P1-213)', async () => {
    const people = [
      { candidateId: 'sara', name: 'Sara Al Qahtani' },
      { candidateId: 'arjun', name: 'Arjun Menon' },
      { candidateId: 'huda', name: 'Huda Al Mansoori' },
    ];
    const send = vi.fn(async (): Promise<SendOutcome> => ({ status: 'noEmail', requestId: 'r-arjun' }));
    const { result } = setup(async ({ candidateId }) => ready({ requestId: `r-${candidateId}` }), undefined, send);
    await act(() => result.current.onOpen(people));
    await act(() => expect(result.current.onSend()).rejects.toThrow(/^noEmail$/));
    expect(result.current.refusedName).toBe('Arjun Menon');
    expect(result.current.sendError).toBe('noEmail');
    expect(result.current.status).toBe('ready');
  });

  it("the template's ask is kept for the unedited check; a model draft has none", async () => {
    const template = setup(async () => ready({ drafted: null }));
    await act(() => template.result.current.onOpen(SARA));
    expect(template.result.current.people[0]?.templateAsk).toContain('(1) “Cut the cost per request by 40%.”');
    const drafted = setup(async () => ready());
    await act(() => drafted.result.current.onOpen(SARA));
    expect(drafted.result.current.people[0]?.templateAsk).toBeNull();
  });

  // SAFETY: mutation check: computed templateAsk only when draft.saved === null -> this test failed
  it('a saved edit of the template that changed only the greeting keeps its ask, so Send stays off as on the server', async () => {
    const saved = setup(async () => ready({ drafted: null, saved: 'Dear Sara,' }));
    await act(() => saved.result.current.onOpen(SARA));
    expect(saved.result.current.people[0]?.source).toBe('saved');
    expect(saved.result.current.people[0]?.templateAsk).toContain('(1) “Cut the cost per request by 40%.”');
    expect(saved.result.current.people[0]?.templateAsk).toContain('shows the work behind this point?');
  });

  // SAFETY: mutation check: added the person's name and message to the shared text (`${shareText(share, url)} ${person.name} ${person.message}`) -> this test failed
  it('Scenario: The shared text carries no personal data: "Copy link" copies one generic line and the link, never her name, address or message', async () => {
    const services = linkServices();
    const props = { jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy };
    const { result } = renderHook(() => useEvidenceRequestController(props, services as never), { wrapper });
    await act(() => result.current.onOpen(SARA));
    act(() =>
      result.current.onMessageChange('r1', 'Hi Sara, could you share the dashboard? sara.alqahtani@example.com'),
    );
    await act(() => result.current.onShareLink('copy'));
    expect(services.prepareEvidenceRequestLink).toHaveBeenCalledWith({ requestId: 'r1' });
    expect(result.current.status).toBe('shareLink');
    expect(result.current.link).toEqual({ url: 'https://credalent.example/r/tok_abc', text: TEXT, how: 'copy' });
    expect(services.copyText).toHaveBeenCalledWith(TEXT);
    expect(result.current.copied).toBe('link');
    const shared = [...services.copyText.mock.calls.flat(), whatsAppUrl(result.current.link?.text ?? '')].join(' ');
    expect(shared).not.toMatch(/Sara|Qahtani|alqahtani|@|dashboard/i);
    // The WhatsApp address carries the text only, never a number.
    expect(whatsAppUrl(TEXT)).toBe(`https://wa.me/?text=${encodeURIComponent(TEXT)}`);
    expect(new URL(whatsAppUrl(TEXT)).pathname).toBe('/');
  });

  // SAFETY: mutation check: called sendEvidenceRequests at the end of onShareLink -> this test failed (sent on copy)
  it('Scenario: A link request is sent only on "I sent it": copying or sharing sends nothing, Back leaves it a draft', async () => {
    const services = linkServices();
    const props = { jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy };
    const { result } = renderHook(() => useEvidenceRequestController(props, services as never), { wrapper });
    await act(() => result.current.onOpen(SARA));
    await act(() => result.current.onShareLink('whatsapp'));
    // Share on WhatsApp copies nothing: its link opens WhatsApp with the text.
    expect(services.copyText).not.toHaveBeenCalled();
    expect(result.current.link?.how).toBe('whatsapp');
    await act(() => result.current.onCopy());
    expect(services.copyText).toHaveBeenCalledWith(TEXT);
    expect(services.sendEvidenceRequests).not.toHaveBeenCalled();
    act(() => result.current.onBack());
    expect(result.current.status).toBe('ready');
    expect(result.current.link).toBeNull();
    expect(services.sendEvidenceRequests).not.toHaveBeenCalled();

    await act(() => result.current.onShareLink('copy'));
    await act(() => result.current.onSentIt());
    expect(services.sendEvidenceRequests).toHaveBeenCalledWith({
      requests: [{ requestId: 'r1', message: expect.stringMatching(/^Hi Sara,/), portalToken: 'tok_abc' }],
      followUp: true,
      reason: expect.any(String),
    });
    expect(result.current.status).toBe('sent');
    expect(result.current.link).toBeNull();
  });

  it('Scenario Outline row "Share on WhatsApp, then I sent it": sent by the link shared, nothing copied', async () => {
    const services = linkServices();
    const props = { jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy };
    const { result } = renderHook(() => useEvidenceRequestController(props, services as never), { wrapper });
    await act(() => result.current.onOpen(SARA));
    await act(() => result.current.onShareLink('whatsapp'));
    await act(() => result.current.onSentIt());
    expect(services.copyText).not.toHaveBeenCalled();
    expect(services.sendEvidenceRequests).toHaveBeenCalledWith(
      expect.objectContaining({ requests: [expect.objectContaining({ portalToken: 'tok_abc' })] }),
    );
    expect(result.current.status).toBe('sent');
  });

  it('a link that could not be made says why and leaves the preview; a refused "I sent it" stays on the link', async () => {
    const services = linkServices();
    const props = { jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: false, policy };
    const { result } = renderHook(() => useEvidenceRequestController(props, services as never), { wrapper });
    await act(() => result.current.onOpen(SARA));
    expect(result.current.linkReason).toBe('off');
    services.prepareEvidenceRequestLink.mockResolvedValueOnce({ status: 'notAssessed' });
    await act(() => expect(result.current.onShareLink('copy')).rejects.toThrow('notAssessed'));
    expect(result.current.status).toBe('ready');
    expect(result.current.shareError).toBe('notAssessed');
    await act(() => result.current.onShareLink('copy'));
    expect(result.current.shareError).toBeNull();
    services.sendEvidenceRequests.mockResolvedValueOnce({ status: 'alreadySent' });
    await act(() => expect(result.current.onSentIt()).rejects.toThrow('alreadySent'));
    expect(result.current.status).toBe('shareLink');
    expect(result.current.sendError).toBe('alreadySent');
  });

  it('AIV-P1-204: "Make a new link" for a waiting request shows its chip, then the new link once with the generic text', async () => {
    const services = linkServices();
    const props = { jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy };
    const { result } = renderHook(() => useEvidenceRequestController(props, services as never), { wrapper });
    services.openEvidenceRequest.mockResolvedValueOnce({ status: 'linkSent', requestId: 'r1', state: 'expired' });
    await act(() => result.current.onOpen(SARA));
    expect(result.current.status).toBe('linkSent');
    expect(result.current.requestState).toBe('expired');
    expect(result.current.people[0]?.name).toBe('Sara Al Qahtani');
    act(() => result.current.onReissuePreview());
    expect(services.reissueEvidenceRequestLink).not.toHaveBeenCalled();
    await act(() => result.current.onReissue());
    expect(services.reissueEvidenceRequestLink).toHaveBeenCalledWith({ requestId: 'r1' });
    expect(result.current.status).toBe('linked');
    expect(result.current.link?.text).toBe(TEXT.replace('tok_abc', 'tok_new'));
    services.copyText.mockRejectedValueOnce(new Error('denied'));
    await act(() => result.current.onCopy());
    expect(result.current.copied).toBe('failed');
    // Closed: the link is gone from the page and is never shown again.
    act(() => result.current.onCancel());
    expect(result.current.link).toBeNull();
    services.reissueEvidenceRequestLink.mockResolvedValueOnce({ status: 'failed' });
    await act(() => expect(result.current.onReissue()).rejects.toThrow('failed'));
  });
  it.each(['nothing', 'notAssessed'] as const)(
    'AIV-P2-163: one person refused with %s may still get only questions and practical facts',
    async (refused) => {
      const { result, openEvidenceRequest } = setup(async (input) =>
        'questionsOnly' in input ? ready({ claims: [], drafted: null }) : { status: refused },
      );
      await act(() => result.current.onOpen(SARA));
      expect(result.current.status).toBe(refused);
      expect(result.current.askOwn?.name).toBe('Sara Al Qahtani');
      act(() => result.current.askOwn?.onOpen());
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(openEvidenceRequest).toHaveBeenLastCalledWith({ candidateId: 'sara', jobId: 'job', questionsOnly: true });
      expect(result.current.askOwn).toBeUndefined();
      // Nothing about the work: the template thanks her and asks the questions on the upload page.
      expect(result.current.people[0]?.message).toBe(
        'Hi Sara,\n\nThank you for applying for Senior AI Engineer. Could you answer a few questions for us? It takes a few minutes.',
      );
    },
  );

  it('AIV-P2-163: a bulk opening offers no questions-only draft for those it leaves out', async () => {
    const { result } = setup(async (input) => (input.candidateId === 'sara' ? ready() : { status: 'notAssessed' }));
    await act(() => result.current.onOpen([...SARA, { candidateId: 'karim', name: 'Karim Nasser' }]));
    expect(result.current.askOwn).toBeUndefined();
  });
});

// AIV-P1-783 (F90).
const phrases = { phrases: ['the cost-per-request reduction'], examples: ['a dashboard export'] };
const openUndrafted = async (redraftEvidenceRequest: () => Promise<{ drafted: DraftPreview['drafted'] }>) => {
  const { result } = renderHook(
    () =>
      useEvidenceRequestController({ jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy }, {
        openEvidenceRequest: async () => ready({ drafted: null }),
        redraftEvidenceRequest,
      } as never),
    { wrapper },
  );
  await act(() => result.current.onOpen(SARA));
  expect(result.current.people[0]).toMatchObject({ source: 'template' });
  expect(result.current.people[0]?.templateAsk).not.toBeNull();
  return result;
};

describe('Scenario: Drafting failed: "Try again"', () => {
  it('shows the drafted message in place of the template, which may then be sent', async () => {
    const redraft = vi.fn(async () => ({ drafted: phrases }));
    const result = await openUndrafted(redraft);
    await act(async () => expect(await result.current.onTryAgain('r1')).toBe(true));
    expect(redraft).toHaveBeenCalledWith({ requestId: 'r1' });
    expect(result.current.people[0]).toMatchObject({ source: 'model', templateAsk: null });
    expect(result.current.people[0]?.message).toContain('(1) the cost-per-request reduction');
    expect(result.current.redraft).toEqual({});
  });

  it('says so when it fails again, and can be pressed again', async () => {
    const redraft = vi.fn(async (): Promise<{ drafted: null }> => Promise.reject(new Error('offline')));
    const result = await openUndrafted(redraft);
    for (const times of [1, 2]) {
      await act(async () => expect(await result.current.onTryAgain('r1')).toBe(false));
      expect(redraft).toHaveBeenCalledTimes(times);
      expect(result.current.redraft).toEqual({ r1: 'failed' });
    }
    expect(result.current.people[0]?.source).toBe('template');
  });

  // SAFETY: mutation check: refused a second request while any was drafting -> this test failed (Arjun was never asked for)
  it('in a bulk preview each person is drafted on their own, while another still is', async () => {
    const landings = new Map<string, (outcome: { drafted: DraftPreview['drafted'] }) => void>();
    const { result } = renderHook(
      () =>
        useEvidenceRequestController({ jobId: 'job', jobTitle: 'Senior AI Engineer', canSend: true, policy }, {
          openEvidenceRequest: async ({ candidateId }: { candidateId: string }) =>
            ready({ requestId: candidateId, drafted: null }),
          redraftEvidenceRequest: ({ requestId }: { requestId: string }) =>
            new Promise((land) => landings.set(requestId, land)),
        } as never),
      { wrapper },
    );
    await act(() => result.current.onOpen([...SARA, { candidateId: 'arjun', name: 'Arjun Menon' }]));
    act(() => void result.current.onTryAgain('sara'));
    act(() => void result.current.onTryAgain('arjun'));
    expect(result.current.redraft).toEqual({ sara: 'drafting', arjun: 'drafting' });
    await act(async () => landings.get('arjun')?.({ drafted: phrases }));
    expect(result.current.redraft).toEqual({ sara: 'drafting' });
    await act(async () => landings.get('sara')?.({ drafted: null }));
    expect(result.current.redraft).toEqual({ sara: 'failed' });
    expect(result.current.people.map((p) => p.source)).toEqual(['template', 'model']);
  });

  it('never replaces what the person wrote while it was drafting', async () => {
    const landings: ((outcome: { drafted: DraftPreview['drafted'] }) => void)[] = [];
    const result = await openUndrafted(() => new Promise((land) => landings.push(land)));
    let again: Promise<boolean> | undefined;
    act(() => void (again = result.current.onTryAgain('r1')));
    act(() => result.current.onMessageChange('r1', 'Hi Sara, the caching write-up, please.'));
    await act(async () => {
      landings.shift()?.({ drafted: phrases });
      await again;
    });
    expect(result.current.people[0]?.message).toBe('Hi Sara, the caching write-up, please.');
  });
});
