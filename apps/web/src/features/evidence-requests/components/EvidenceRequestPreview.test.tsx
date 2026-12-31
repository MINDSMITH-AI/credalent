// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PreviewPerson, RequestPreviewView } from '../domain/request.ts';
import { EvidenceRequestPreview } from './EvidenceRequestPreview.tsx';

// AIV-P1-038, AIV-P1-039: the evidence request preview, for one person and for several, and its send. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const person = (name: string, message: string, over: Partial<PreviewPerson> = {}): PreviewPerson => ({
  requestId: `r-${name}`,
  confirmLogin: false,
  name,
  message,
  source: 'model',
  competencies: 2,
  claims: ['Cut the cost per request by 40%.', 'States they built a Gulf Arabic evaluation set.'],
  asks: [],
  links: [],
  listedProfile: null,
  templateAsk: null,
  ...over,
});
const view = (people: PreviewPerson[], over: Partial<RequestPreviewView> = {}): RequestPreviewView => ({
  jobId: 'job-sae',
  status: 'ready',
  reason: 'Missing backlog evidence',
  onReasonChange: vi.fn(),
  people,
  skipped: [],
  saved: null,
  opened: 1,
  canSend: true,
  linkReason: null,
  requestState: null,
  shareError: null,
  followUp: true,
  policy: { afterDays: 2, maxCount: 2 },
  redraft: null,
  onTryAgain: vi.fn(async () => true),
  sendError: null,
  refusedName: null,
  link: null,
  copied: null,
  onReissuePreview: vi.fn(),
  onReissue: vi.fn(async () => undefined),
  onCopy: vi.fn(async () => undefined),
  onShareLink: vi.fn(async () => undefined),
  onSentIt: vi.fn(async () => undefined),
  onBack: vi.fn(),
  onMessageChange: vi.fn(),
  onMessageBlur: vi.fn(),
  onFollowUpChange: vi.fn(),
  onListedProfileChange: vi.fn(),
  onSend: vi.fn(async () => undefined),
  onCancel: vi.fn(),
  ...over,
});
const show = (v: RequestPreviewView) =>
  render(
    <IntlProvider {...intl}>
      <EvidenceRequestPreview view={v} />
    </IntlProvider>,
  );

// AIV-P1-466: a candidate with nothing on file is asked, per competency, for work that would show it.
describe('Feature: Ask a candidate with nothing on file for evidence', () => {
  it('Scenario: the draft lists one line per competency, "Nothing is on file for …", and says what it covers', () => {
    const asks = [
      { name: 'Lead and grow product organization', expected: 'Teams the candidate built or led.' },
      { name: 'Own product outcomes', expected: 'Metrics the candidate owned.' },
    ];
    show(view([person('Anjali Iyer', 'Hi Anjali,', { claims: [], competencies: 0, asks })]));
    const items = screen.getByRole('region', { name: 'What it asks for' });
    expect(
      within(items)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'We would like to see work for Lead and grow product organization: Teams the candidate built or led.',
      'We would like to see work for Own product outcomes: Metrics the candidate owned.',
    ]);
    expect(document.body.textContent).toContain('Asks to see work for 2 things the job needs.');
    expect(document.body.textContent).not.toContain('public repository');
  });
});

// AIV-P1-210: a GitHub profile the CV lists that Credalent could not read is its own item.
describe('Feature: Ask for a public repository when the GitHub profile on a CV cannot be read', () => {
  it('Scenario: The listed profile alone can be requested: the preview lists 1 item, which cannot be left out', () => {
    show(view([person('Maria Santos', 'Hi Maria,', { claims: [], competencies: 0, listedProfile: true })]));
    const items = screen.getByRole('region', { name: 'What it asks for' });
    expect(
      within(items)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['A public repository of your own work']);
    expect(within(items).queryByRole('checkbox')).toBeNull();
    expect(document.body.textContent).toContain('Asks for a public repository of the candidate’s own work.');
    expect(document.body.textContent).not.toContain('Nothing rests on a claim for this job');
  });

  it('Scenario: The listed profile sits next to claim items, and I can leave it out', async () => {
    const v = view([person('Maria Santos', 'Hi Maria,', { listedProfile: true })]);
    show(v);
    const items = screen.getByRole('region', { name: 'What it asks for' });
    const listed = within(items).getAllByRole('listitem');
    expect(listed).toHaveLength(3);
    expect(listed[0]?.textContent).toBe('“Cut the cost per request by 40%.”');
    const box = within(items).getByRole('checkbox', { name: 'A public repository of your own work' });
    expect((box as HTMLInputElement).checked).toBe(true);
    // The keyboard path: Space on the focused checkbox leaves it out.
    box.focus();
    await userEvent.keyboard(' ');
    expect(v.onListedProfileChange).toHaveBeenCalledWith('r-Maria Santos', false);
  });

  it('a request with no listed-profile item lists its claims only, with nothing to tick', () => {
    show(view([person('Sara Al Qahtani', 'Hi Sara,')]));
    const items = screen.getByRole('region', { name: 'What it asks for' });
    expect(within(items).getAllByRole('listitem')).toHaveLength(2);
    expect(within(items).queryByRole('checkbox')).toBeNull();
  });
});

describe('Feature: Drafted evidence request shown as a preview', () => {
  it('Scenario: See what she will see: a link that opens the upload page preview in a new tab, between Cancel and Send', () => {
    show(view([person('Sara Al Qahtani', 'Hi Sara,')]));
    const link = screen.getByRole<HTMLAnchorElement>('link', {
      name: 'Preview: see what Sara will see, in a new tab',
    });
    expect(link.getAttribute('href')).toBe('/app/jobs/job-sae/requests/r-Sara Al Qahtani/preview');
    // A new tab: the dialog and its unsent draft stay open behind it.
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');
    // The dialog's own × close button has no text, so it is not part of the order.
    const order = [...document.querySelectorAll('button, a')].map((e) => e.textContent).filter(Boolean);
    // Short words with an icon, so the five fit one row; "Share on WhatsApp" stays the button's name.
    expect(order).toEqual(['Cancel', 'Preview', 'Copy link', 'WhatsApp', 'Send request']);
    expect(screen.getByRole('button', { name: 'Share on WhatsApp' })).toBeTruthy();
  });

  it('Scenario: Sara’s preview: not sent yet, her drafted message editable, and a link to copy where sending is off', async () => {
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')], { canSend: false });
    show(v);
    const card = screen.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' });
    expect(within(card).getByText('Not sent yet')).toBeTruthy();
    const field = within(card).getByRole('textbox', { name: 'Message, drafted by Credalent' });
    // First focus in a dialog is Cancel, not the field.
    expect(document.activeElement).toBe(within(card).getByRole('button', { name: 'Cancel' }));
    expect(card.textContent).toContain(
      'Covers the 2 competencies that rest on claims. The page shows the candidate this message and everything you ask for below.',
    );
    expect(within(card).getByRole('button', { name: 'Copy link' })).toBeTruthy();
    await userEvent.type(field, '!');
    expect(v.onMessageChange).toHaveBeenCalledWith('r-Sara Al Qahtani', 'Hi Sara,!');
    await userEvent.tab();
    expect(v.onMessageBlur).toHaveBeenCalledWith('r-Sara Al Qahtani');
  });

  it('Scenario: Cancel sends nothing: Cancel and Escape close it', async () => {
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')]);
    show(v);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(v.onCancel).toHaveBeenCalledTimes(2);
  });

  it('Scenario: the note under the preview: "No automatic reminders." when follow-up is off (AIV-P1-512)', () => {
    const { rerender } = show(view([person('Sara Al Qahtani', 'Hi Sara,')]));
    const note =
      'Nothing is sent until you confirm. Cancel keeps a draft, not sent: open it again with “Request evidence”. A reminder after 2 days, at most twice. Two minutes for the candidate. Declining costs nothing.';
    expect(screen.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' }).textContent).toContain(
      note,
    );
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={view([person('Sara Al Qahtani', 'Hi Sara,')], { followUp: false })} />
      </IntlProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' }).textContent).toContain(
      'Nothing is sent until you confirm. Cancel keeps a draft, not sent: open it again with “Request evidence”. No automatic reminders.',
    );
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={view([person('Youssef Aziz', 'Hi,'), person('Paolo Garcia', 'Hi,')])} />
      </IntlProvider>,
    );
    // The bulk note says only the first sentence: the reminders are in its consequence line.
    expect(screen.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' }).textContent).toContain(
      'Nothing is sent until you confirm. Cancel keeps each draft, not sent: open it again with “Request evidence”.',
    );
  });

  // SAFETY: mutation check: rendered the projection Kpi with a number (open claims minus one) -> this test failed
  it('Scenario: the Kpis state their basis: open claims now are Observed, "if they answer" is Not yet available (AGENTS.md 1.6, 1.7)', () => {
    show(view([person('Youssef Aziz', 'Hi,'), person('Paolo Garcia', 'Hi,')]));
    const region = screen.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    const now = within(region).getByText('Open claims now').parentElement;
    expect(now?.textContent).toContain('4');
    expect(now?.textContent).toContain('Observed');
    const later = within(region).getByText('Open claims if all 2 answer').parentElement;
    expect(later?.textContent).toContain('Not yet available');
    expect(later?.querySelector('.tabular-nums')).toBeNull(); // a projection has no figure
    // AIV-P1-777: what a reply can change is said before anything is sent.
    expect(later?.textContent).toContain(
      'Files and links a candidate sends for a claim stay claims, counting zero, until an independent source, such as a reference, confirms them. A note always counts zero.',
    );
  });

  it('Scenario: Bulk preview: each person gets their own message for their role', () => {
    show(
      view([
        person('Youssef Aziz', 'Hi Youssef, … the route optimiser you built …'),
        person('Paolo Garcia', 'Hi Paolo, … the migration to event sourcing you led …'),
      ]),
    );
    const card = screen.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    expect(card.textContent).toContain(
      'Youssef Aziz and Paolo Garcia each get a message naming only their own gaps, with a two-minute upload page. Reminders after 2 days, at most twice. Replies go to you.',
    );
    expect(within(card).getByRole<HTMLTextAreaElement>('textbox', { name: 'Message to Youssef Aziz' }).value).toContain(
      'route optimiser',
    );
    expect(within(card).getByRole<HTMLTextAreaElement>('textbox', { name: 'Message to Paolo Garcia' }).value).toContain(
      'event sourcing',
    );
    expect(within(card).getByRole('button', { name: 'Send 2 requests' })).toBeTruthy();
  });

  it('Scenario: Reminder copy follows the workspace settings (AIV-P1-107): after 3 days, at most once', () => {
    const people = ['Priya Nair', 'Omar Al Suwaidi', 'Maria Santos'].map((name) => person(name, `Hi ${name},`));
    show(view(people, { policy: { afterDays: 3, maxCount: 1 } }));
    const card = screen.getByRole('dialog', { name: 'Preview: evidence requests to 3 people' });
    expect(card.textContent).toContain(
      'Priya Nair, Omar Al Suwaidi, and Maria Santos each get a message naming only their own gaps, with a two-minute upload page. Reminders after 3 days, at most once. Replies go to you.',
    );
    expect(within(card).getByText('Not sent yet')).toBeTruthy();
    expect(
      within(card).getByRole('checkbox', { name: 'Follow up automatically after 3 days, at most once' }),
    ).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Send 3 requests' })).toBeTruthy();
  });

  it('says "No automatic reminders" when follow-up is unticked, and offers no checkbox when the workspace never follows up', () => {
    const people = ['Priya Nair', 'Omar Al Suwaidi'].map((name) => person(name, `Hi ${name},`));
    const { rerender } = show(view(people, { followUp: false }));
    expect(screen.getByRole('dialog').textContent).toContain('No automatic reminders. Replies go to you.');
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={view(people, { policy: { afterDays: 2, maxCount: 0 } })} />
      </IntlProvider>,
    );
    expect(screen.getByRole('dialog').textContent).toContain('No automatic reminders.');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('Scenario: Model unavailable: the template is labelled as such, editable, still a preview', () => {
    const ask = 'For Senior AI Engineer, could you share work that shows:\n(1) "Cut the cost per request by 40%."';
    show(view([person('Sara Al Qahtani', `Hello,\n${ask}`, { source: 'template', templateAsk: ask })]));
    const field = screen.getByRole('textbox', { name: 'Message' });
    expect(field.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText(/could not draft this message/)).toBeTruthy();
    expect(screen.queryByText('Message, drafted by Credalent')).toBeNull();
  });

  // AIV-P2-165: "Ask your own questions" quotes no claim, so there is nothing to rewrite and it is sendable.
  // SAFETY: mutation check: dropped `templateAsk !== null` from the note's condition -> this test failed (the note showed)
  it('Scenario: A questions-only draft shows no "could not draft" hint and can be sent', () => {
    show(view([person('Maria Santos', 'Hi Maria,', { source: 'template', claims: [], competencies: 0 })]));
    expect(screen.queryByText(/could not draft this message/)).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Message' }).getAttribute('aria-describedby')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send request' }).hasAttribute('disabled')).toBe(false);
  });

  it('drafting is announced, never drawn above the table, and the opener keeps focus', () => {
    show(view([], { status: 'drafting' }));
    const status = screen.getByText('Drafting the message…');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.className).toBe('sr-only');
    // Mounted empty with the preview, so the drafting text is announced when it arrives.
    cleanup();
    show(view([], { status: 'idle' }));
    expect(document.querySelector('[aria-live="polite"].sr-only')?.textContent).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['nothing', 'Nothing rests on a claim for this job, so there is nothing to request.'],
    ['alreadySent', 'An evidence request to this candidate is already on its way for this job.'],
    ['failed', 'The request could not be drafted.'],
  ] as const)('the %s state says so in a dialog, never above the table, with no preview', async (status, text) => {
    const onCancel = vi.fn();
    show(view([], { status, onCancel }));
    const dialog = screen.getByRole('dialog', { name: 'Request evidence' });
    expect(within(dialog).getByText(text)).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /^Preview/ })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe('Feature: Send evidence requests after the preview', () => {
  // AIV-P1-517: the reason is the request's audit note, so Send waits for it.
  it('Scenario: Send waits for a reason, typed in "Reason, recorded in the audit log"', async () => {
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')], { reason: '' });
    show(v);
    expect((screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'M');
    expect(v.onReasonChange).toHaveBeenCalledWith('M');
  });

  it('Scenario: Send one request: only "Send request" sends, with the follow-up choice, then the sent line', async () => {
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')]);
    const { rerender } = show(v);
    expect(v.onSend).not.toHaveBeenCalled();
    const box = screen.getByRole('checkbox', { name: 'Follow up automatically after 2 days, at most twice' });
    expect((box as HTMLInputElement).checked).toBe(true);
    await userEvent.click(box);
    expect(v.onFollowUpChange).toHaveBeenCalledWith(false);
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(v.onSend).toHaveBeenCalledOnce();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={{ ...v, status: 'sent' }} />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe(
      'Evidence request sent to Sara Al Qahtani. Their assessment updates when they reply. Nothing else changed.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Scenario: Send in bulk: "Send 3 requests", then "3 evidence requests sent."', () => {
    const people = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'].map((name) => person(name, `Hi ${name},`));
    show(view(people, { status: 'sent' }));
    expect(screen.getByRole('status').textContent).toBe(
      '3 evidence requests sent. My desk will tell you if anyone goes quiet.',
    );
  });

  it('Scenario: Double click sends once: a second press while sending is a no-op', async () => {
    const pending = Promise.withResolvers<void>();
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')], { onSend: vi.fn(() => pending.promise) });
    show(v);
    const send = screen.getByRole('button', { name: 'Send request' });
    // Two presses of their own, before the answer: a double click's second never gets this far (AIV-P1-767).
    fireEvent.click(send);
    fireEvent.click(send);
    expect(v.onSend).toHaveBeenCalledOnce();
    pending.resolve();
  });

  // SAFETY: mutation check: dropped `|| unedited` from confirmDisabled in EvidenceRequestPreview.tsx -> this test failed
  it('the unedited template cannot be sent; once its quoted claims are rewritten it can', () => {
    const ask = 'could you share anything that shows the work behind this point?\n(1) “Cut cost by 40%.”';
    const template = person('Sara Al Qahtani', `Hello,\n\nTo complete … ${ask}`, {
      source: 'template',
      templateAsk: ask,
    });
    const { rerender } = show(view([template]));
    expect((screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/it cannot be sent as it stands/)).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={view([{ ...template, message: 'Hello, could you share the cost dashboard?' }])} />
      </IntlProvider>,
    );
    expect((screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a saved edit that changed only the greeting is still the template: Send off, the note shown', () => {
    const ask = 'could you share anything that shows the work behind this point?\n(1) “Cut cost by 40%.”';
    show(view([person('Sara Al Qahtani', `Dear Sara,\n\n${ask}`, { source: 'saved', templateAsk: ask })]));
    expect((screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/it cannot be sent as it stands/)).toBeTruthy();
  });

  it.each([
    ['alreadySent', 'This request was sent already. Nothing was sent again.'],
    ['noEmail', 'There is no email address on file for this candidate. Nothing was sent.'],
  ] as const)('a refused send (%s) says why, and Send can be pressed again', async (sendError, text) => {
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')], {
      sendError,
      onSend: vi.fn(async () => Promise.reject(new Error(sendError))),
    });
    show(v);
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  // Scenario "A request is Sent only when its email was queued": nothing was saved, so it reads Not sent, and tries again.
  it('Scenario: A send that did not go through reads "Not sent" with its icon, and the confirm reads "Try again"', async () => {
    const onSend = vi.fn(async () => Promise.reject(new Error('failed')));
    const v = view([person('Sara Al Qahtani', 'Hi Sara,')], { onSend });
    const { rerender } = show(v);
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Not sent That did not go through. Try again: a request is never sent twice.');
    expect(alert.querySelector('svg')).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={{ ...v, sendError: 'failed' }} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onSend).toHaveBeenCalledTimes(2);
  });
});

describe('Feature: Send an evidence request any way: by email, or by a link you copy or share (AIV-P1-204, AIV-P2-163)', () => {
  const sara = person('Sara Al Qahtani', 'Hi Sara, could you share the cost dashboard?');
  const TEXT =
    'You have been asked for a few details about your job application. Open your private link: http://localhost/r/tok_abc\n\nCredalent uses AI to summarise evidence for the recruiter. A person makes every decision. Your recruiter may review this summary in ChatGPT or Claude.';
  const link = { url: 'http://localhost/r/tok_abc', text: TEXT, how: 'copy' as const };

  it('Scenario: Without email, the confirm is "Copy link", with "Share on WhatsApp" beside it, and says why', async () => {
    const v = view([sara], { canSend: false, linkReason: 'off' });
    show(v);
    const card = screen.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' });
    const confirm = within(card).getByRole<HTMLButtonElement>('button', { name: 'Copy link' });
    expect(confirm.disabled).toBe(false);
    expect(card.textContent).toContain('Credalent does not email it');
    expect(card.textContent).toContain('Sending email is off here.');
    expect(within(card).queryByRole('button', { name: 'Send request' })).toBeNull();
    // Credalent cannot email the reminders, so it offers no follow-up choice.
    expect(within(card).queryByRole('checkbox')).toBeNull();
    await userEvent.click(confirm);
    expect(v.onShareLink).toHaveBeenCalledWith('copy');
    await userEvent.click(within(card).getByRole('button', { name: 'Share on WhatsApp' }));
    expect(v.onShareLink).toHaveBeenLastCalledWith('whatsapp');
    expect(v.onSend).not.toHaveBeenCalled();
  });

  it.each([
    ['noEmail', 'No email on file for this candidate.'],
    ['off', 'Sending email is off here.'],
  ] as const)('Scenario: The preview says why Credalent cannot email it (%s, AIV-P1-286)', (linkReason, why) => {
    show(view([sara], { canSend: false, linkReason }));
    expect(screen.getByText(why)).toBeTruthy();
  });

  it('a link that could not be made says why', () => {
    show(view([sara], { shareError: 'notAssessed' }));
    expect(screen.getByText('Assess them fully first. No link was made.').tagName).toBe('OUTPUT');
  });

  // SAFETY: mutation check: dropped `|| unedited` from confirmDisabled in EvidenceRequestPreview.tsx -> this test failed
  it('the unedited template cannot go by link either, and the bulk preview stays disabled', () => {
    const ask = '(1) “Cut cost by 40%.”';
    show(
      view([person('Sara Al Qahtani', `Hello,\n${ask}`, { source: 'template', templateAsk: ask })], { canSend: true }),
    );
    for (const name of ['Send request', 'Copy link', 'Share on WhatsApp'])
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    cleanup();
    show(view([sara, person('Arjun Menon', 'Hi Arjun,')], { canSend: false }));
    // The bulk preview is unchanged (AIV-P1-107): "Send 2 requests", disabled, saying why, and no link to share.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send 2 requests' }).disabled).toBe(true);
    expect(screen.getByText(/Sending is not switched on yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  });

  it('Scenario: The link step: the generic text and link, Copy and WhatsApp, and only "I sent it" sends it', async () => {
    const v = view([sara], { status: 'shareLink', link });
    const { rerender } = show(v);
    const card = screen.getByRole('dialog', { name: 'Send the link to Sara Al Qahtani yourself' });
    expect(within(card).getByRole<HTMLInputElement>('textbox', { name: 'Link to the upload page' }).value).toBe(
      link.url,
    );
    expect(within(card).getByRole<HTMLTextAreaElement>('textbox', { name: 'Text to send, with the link' }).value).toBe(
      TEXT,
    );
    // Scenario "The shared text carries no personal data": the address is wa.me with the text only, no number.
    const whatsApp = within(card).getByRole<HTMLAnchorElement>('link', { name: 'Share on WhatsApp' });
    expect(whatsApp.href).toBe(`https://wa.me/?text=${encodeURIComponent(TEXT)}`);
    expect(whatsApp.target).toBe('_blank');
    expect(whatsApp.rel).toBe('noopener noreferrer');
    expect(card.textContent).not.toMatch(/Sara,|cost dashboard/);
    expect(card.textContent).toContain(
      'If they do not answer, Credalent reminds them by email after 2 days, at most twice, then shows Quiet.',
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Copy the text and link' }));
    expect(v.onCopy).toHaveBeenCalledOnce();
    expect(v.onSentIt).not.toHaveBeenCalled();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={{ ...v, copied: 'link' }} />
      </IntlProvider>,
    );
    expect(screen.getByText('Text and link copied.').tagName).toBe('OUTPUT');
    await userEvent.click(screen.getByRole('button', { name: 'I sent it' }));
    expect(v.onSentIt).toHaveBeenCalledOnce();
  });

  it('the link step: Back sends nothing; WhatsApp chosen has focus; with no email no reminder is promised', async () => {
    const v = view([sara], { status: 'shareLink', link: { ...link, how: 'whatsapp' }, canSend: false });
    show(v);
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Share on WhatsApp' }));
    expect(
      screen.getByText(
        'Credalent cannot email them, so no reminder goes. If they do not answer, the request shows Quiet.',
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(v.onBack).toHaveBeenCalledOnce();
    expect(v.onSentIt).not.toHaveBeenCalled();
  });

  it('Scenario: A new link is shown once with the generic text, and Close', async () => {
    const v = view([sara], { status: 'linked', link });
    show(v);
    const panel = screen.getByRole('dialog', { name: 'Evidence request to Sara Al Qahtani' });
    expect(panel.textContent).toContain(
      'Shown once. Send it to Sara Al Qahtani yourself. Credalent has not emailed it.',
    );
    expect(within(panel).getByRole<HTMLInputElement>('textbox', { name: 'Link to the upload page' }).value).toBe(
      link.url,
    );
    expect(within(panel).queryByRole('button', { name: 'I sent it' })).toBeNull();
    // Keyboard path: Copy is reached by Tab and pressed with Enter.
    within(panel).getByRole('button', { name: 'Copy the text and link' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(v.onCopy).toHaveBeenCalledOnce();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Close' }).find((b) => b.textContent === 'Close') as HTMLElement,
    );
    expect(v.onCancel).toHaveBeenCalledOnce();
  });

  it('Scenario: An expired link is replaced on a person\'s choice: its chip, "Make a new link", then only its confirm', async () => {
    const v = view([sara], { status: 'linkSent', requestState: 'expired' });
    const { rerender } = show(v);
    expect(screen.getByText('Expired')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
    expect(v.onReissuePreview).toHaveBeenCalledOnce();
    expect(v.onReissue).not.toHaveBeenCalled();
    rerender(
      <IntlProvider {...intl}>
        <EvidenceRequestPreview view={{ ...v, status: 'reissue' }} />
      </IntlProvider>,
    );
    const card = screen.getByRole('dialog', { name: 'Preview: a new upload-page link for Sara Al Qahtani' });
    expect(card.textContent).toContain('The link you have now stops working at once.');
    await userEvent.click(within(card).getByRole('button', { name: 'Make a new link' }));
    expect(v.onReissue).toHaveBeenCalledOnce();
  });
});

describe('Feature: The bulk preview names who has no email and names its own button (AIV-P1-213)', () => {
  const three = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'].map((name) => person(name, `Hi ${name},`));

  it.each([
    [true, 3, 'Send 3 requests'],
    [true, 1, 'Send request'],
    [false, 3, 'Send 3 requests'],
  ] as const)('Scenario Outline: The button names the people (sending on: %s, %i people)', (canSend, n, button) => {
    show(view(three.slice(0, n), { canSend }));
    expect(screen.getByRole('button', { name: button })).toBeTruthy();
  });

  it('Scenario: A refused bulk send names the person with no email', async () => {
    const onSend = vi.fn(async () => Promise.reject(new Error('noEmail')));
    show(view(three, { sendError: 'noEmail', refusedName: 'Arjun Menon', onSend }));
    await userEvent.click(screen.getByRole('button', { name: 'Send 3 requests' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'There is no email address on file for Arjun Menon. Nothing was sent.',
    );
  });
});

// AIV-P2-163: a request of only the recruiter's questions and practical facts, also for someone held.
describe('Feature: Questions and practical facts only', () => {
  it('Scenario: a person refused a draft about the work is offered "Ask your own questions"', async () => {
    const onOpen = vi.fn();
    show(view([], { status: 'notAssessed', askOwn: { name: 'Karim Nasser', onOpen } }));
    expect(screen.getByText('Assess Karim Nasser fully first to ask about competencies.')).toBeTruthy();
    expect(screen.getByText(/nothing in them is scored/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ask your own questions' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('without that offer (a bulk opening), the dialog only closes', () => {
    show(view([], { status: 'notAssessed' }));
    expect(screen.getByText('Assess this candidate fully first to ask about competencies.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask your own questions' })).toBeNull();
  });

  it('a draft with nothing about the work says so, and that nothing in it is scored', () => {
    show(view([person('Karim Nasser', 'Hi Karim,', { claims: [], competencies: 0 })]));
    expect(document.body.textContent).toContain(
      'Asks only your own questions and practical facts: nothing in it is scored.',
    );
    expect(document.body.textContent).toContain(
      'Nothing about their work: only your own questions and the practical facts below.',
    );
    expect(document.body.textContent).not.toContain('public repository');
  });
});

// AIV-P1-783 (F90, F92).
describe('Scenario: Drafting failed', () => {
  const ask = 'Could you share work behind this point?\n(1) “Cut the cost per request by 40%.”';
  const undrafted = person('Sara Al Qahtani', `Hi Sara,\n\n${ask}`, { source: 'template', templateAsk: ask });
  const name = 'Try again to draft the message to Sara Al Qahtani';

  it('"Try again" stands beside writing it by hand, by keyboard, and focus moves to the drafted message', async () => {
    const v = view([undrafted]);
    show(v);
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeTruthy();
    const button = screen.getByRole('button', { name });
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(v.onTryAgain).toHaveBeenCalledExactlyOnceWith(undrafted.requestId);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message' }));
    const dialog = screen.getByRole('dialog');
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('says when it still could not be drafted, and offers nothing over a message the person wrote', () => {
    show(view([undrafted], { redraft: { requestId: undrafted.requestId, failed: true } }));
    screen.getByText(/^The message still could not be drafted\./);
    cleanup();
    show(view([{ ...undrafted, message: 'Hi Sara, could you send the caching write-up?' }]));
    expect(screen.queryByRole('button', { name })).toBeNull();
  });
});

it('Scenario: The candidate sees the recruiter’s message: a copied link says the page shows it, and what else it shows', () => {
  show(view([person('Sara Al Qahtani', 'Hi Sara,')], { canSend: false, linkReason: 'noEmail' }));
  expect(document.body.textContent).toContain(
    'The page shows the candidate this message and everything you ask for below.',
  );
  expect(document.body.textContent).not.toContain('sees only this message');
});
