// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailListView, MessagePage } from '@/features/message-candidates/domain/message.ts';
import { EmailList } from '@/features/message-candidates/components/EmailList.tsx';
import { MessageClient } from './MessageClient.tsx';

// AIV-P2-073, AIV-P2-074: Message candidates with its server actions faked. Synthetic cast (personas.md).

const fake = vi.hoisted(() => ({
  send: vi.fn(),
  sendAll: vi.fn(),
  preview: vi.fn(),
  copy: vi.fn(),
  clipboard: vi.fn(),
}));
vi.mock('@/features/message-candidates/services/message.ts', () => ({
  sendMessage: fake.send,
  sendAllMessages: fake.sendAll,
  previewMessage: fake.preview,
  copyMessage: fake.copy,
}));
vi.mock('@/features/decision-pack', () => ({ copyWhenReady: fake.clipboard }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.clearAllMocks();
  fake.preview.mockResolvedValue({ status: 'ready', subject: 'An update', text: 'Dear Sara,' });
  fake.send.mockResolvedValue({ status: 'sent', count: 3 });
  fake.clipboard.mockImplementation(async (text: Promise<string>) => void (await text));
});

const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const PACK = '0190d4a2-0000-7000-8000-000000000a01';
const SEND = '0190d4a2-0000-7000-8000-000000000c01';
const app = (n: number) => `0190d4a2-0000-7000-8000-00000000d00${n}`;
const person = (n: number, name: string) => ({ applicationId: app(n), name, reachable: true, delivery: null });
const subject = 'An update on your application: Senior AI Engineer';
const page = (over: Partial<MessagePage> = {}): MessagePage => ({
  jobId: JOB,
  job: 'Senior AI Engineer',
  workspace: 'Meridian Talent',
  mayBrand: true,
  sender: 'Ayesha Perera',
  outbound: true,
  kind: 'advance',
  decisions: {
    packId: PACK,
    recordedBy: 'Ayesha Perera',
    recordedAt: new Date('2026-11-18T09:00:00Z'),
    advance: [person(1, 'Sara Al Qahtani'), person(2, 'Arjun Menon'), person(3, 'Huda Al Mansoori')],
    not_advanced: [person(4, 'Maria Santos')],
    hold: [],
  },
  selection: null,
  round: 'Round 2',
  drafts: {
    advance: { subject, text: 'Good news about your application for Senior AI Engineer.' },
    not_advanced: { subject, text: 'Thank you for applying for Senior AI Engineer.' },
    own: { subject: '', text: '' },
  },
  sendId: SEND,
  rankingHref: `/app/jobs/${JOB}/candidates`,
  ...over,
});
const show = (p: MessagePage) =>
  render(
    <IntlProvider {...intl}>
      <MessageClient page={p} />
    </IntlProvider>,
  );

describe('Scenario: Review and send the advance emails', () => {
  it('lists the three with their decision, previews Sara, and sends once from the confirm card', async () => {
    show(page());
    const to = screen.getByRole('region', { name: 'To 3 people' });
    expect(within(to).getByText('Recorded by Ayesha Perera, 18 Nov')).toBeTruthy();
    expect(within(to).getAllByText('Decision: advance to Round 2')).toHaveLength(3);
    expect(within(to).getAllByText('Decision recorded')).toHaveLength(3);
    expect(await screen.findByText('Dear Sara,')).toBeTruthy();
    expect(fake.preview).toHaveBeenCalledWith(expect.objectContaining({ applicationId: app(1), kind: 'advance' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review and send' }));
    const card = screen.getByRole('region', { name: 'Send these emails?' });
    expect(card.textContent).toContain('Each person gets their own email from Ayesha Perera via Meridian Talent.');
    expect(fake.send).not.toHaveBeenCalled();
    // Two presses of their own, before the answer: a double click's second never gets this far (AIV-P1-767).
    const sendButton = within(card).getByRole('button', { name: 'Send' });
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);
    await act(async () => {});
    expect(fake.send).toHaveBeenCalledTimes(1);
    expect(fake.send).toHaveBeenCalledWith({
      jobId: JOB,
      kind: 'advance',
      packId: PACK,
      applicationIds: [app(1), app(2), app(3)],
      subject,
      text: 'Good news about your application for Senior AI Engineer.',
      sendId: SEND,
      when: 'now',
    });
    expect(screen.getByRole('status').textContent).toBe(
      'Sent. Replies will come to your inbox, and each candidate’s timeline shows the email. Back to the ranking',
    );
  });

  it('"Back to edit" sends nothing', async () => {
    show(page());
    await userEvent.click(screen.getByRole('button', { name: 'Review and send' }));
    await userEvent.click(screen.getByRole('button', { name: 'Back to edit' }));
    expect(fake.send).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Review and send' })).toBeTruthy();
  });
});

describe('Scenario: Send all', () => {
  it('sends every group once from its confirm card, and is not offered again after', async () => {
    fake.sendAll.mockResolvedValue({ status: 'sent', count: 4 });
    show(page());
    await userEvent.click(screen.getByRole('button', { name: 'Send all 4' }));
    const card = screen.getByRole('dialog', { name: 'Send 4 emails?' });
    expect(fake.sendAll).not.toHaveBeenCalled();
    await userEvent.click(within(card).getByRole('button', { name: 'Send all 4' }));
    expect(fake.sendAll).toHaveBeenCalledTimes(1);
    expect(fake.sendAll).toHaveBeenCalledWith(expect.objectContaining({ confirmed: true, packId: PACK, when: 'now' }));
    expect(screen.queryByRole('button', { name: 'Send all 4' })).toBeNull();
  });
});

describe('Scenario: The decision and the next step only', () => {
  it('a name or score in the subject says so and offers no send', async () => {
    show(page());
    const box = screen.getByRole('textbox', { name: 'Subject' });
    await userEvent.clear(box);
    await userEvent.type(box, 'Sara, you scored 75');
    expect(screen.getByRole('alert').textContent).toBe('Remove names and scores from the subject line');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect((screen.getByRole('button', { name: 'Review and send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('not taken forward lists Maria with her decision, and the round field is offered for decisions', async () => {
    show(page());
    await userEvent.click(screen.getByRole('radio', { name: 'Decision: not taken forward' }));
    const to = screen.getByRole('region', { name: 'To 1 person' });
    expect(within(to).getByText('Maria Santos')).toBeTruthy();
    expect(within(to).getByText('Decision: do not advance')).toBeTruthy();
    const fields = screen.getByRole('group', { name: 'Personal fields:' });
    expect(
      within(fields)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['First name', 'Job', 'Round details']);
  });
});

const own = () =>
  page({
    kind: 'own',
    decisions: null,
    selection: [person(1, 'Sara Al Qahtani'), person(2, 'Arjun Menon'), person(3, 'Huda Al Mansoori')],
    rankingHref: `/app/jobs/${JOB}/candidates?selected=${app(1)},${app(2)},${app(3)}`,
  });

describe('Scenario: Write and send to three (your own message)', () => {
  it('opens on "Your own message" for the three selected, with First name and Job only', async () => {
    show(own());
    expect((screen.getByRole('radio', { name: 'Your own message' }) as HTMLInputElement).checked).toBe(true);
    const to = screen.getByRole('region', { name: 'To 3 people' });
    expect(within(to).getByText('The 3 you selected in the ranking')).toBeTruthy();
    expect(within(to).getAllByText('Selected in the ranking')).toHaveLength(3);
    const fields = screen.getByRole('group', { name: 'Personal fields:' });
    expect(
      within(fields)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['First name', 'Job']);
    // Nothing written yet: nothing to review.
    expect((screen.getByRole('button', { name: 'Review and send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('writes the first-name field where the cursor is, and sends the selection with its send id', async () => {
    show(own());
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Subject' }),
      'Interview dates have moved: Senior AI Engineer',
    );
    const body = screen.getByRole('textbox', { name: 'Opening paragraph' });
    await userEvent.type(body, 'Hello , the dates moved.');
    (body as HTMLTextAreaElement).setSelectionRange(6, 6);
    await userEvent.click(screen.getByRole('button', { name: 'Insert First name' }));
    expect((body as HTMLTextAreaElement).value).toBe('Hello [First name], the dates moved.');
    await userEvent.click(screen.getByRole('button', { name: 'Review and send' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(fake.send).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'own', packId: null, applicationIds: [app(1), app(2), app(3)], sendId: SEND }),
    );
  });

  it('"Cancel" goes back to the ranking with the selection kept, and sends nothing', () => {
    show(own());
    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/candidates?selected=${app(1)},${app(2)},${app(3)}`,
    );
    expect(fake.send).not.toHaveBeenCalled();
  });
});

describe('Scenario: Email is off in the pilot', () => {
  it('each person has "Copy email" with their own subject and text, and there is no "Send"', async () => {
    fake.copy.mockResolvedValue({ status: 'ready', subject, text: 'Dear Arjun,\n\nYou are through.' });
    show(page({ outbound: false }));
    expect(screen.queryByRole('button', { name: 'Review and send' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Copy email for Arjun Menon' }));
    expect(fake.copy).toHaveBeenCalledWith(expect.objectContaining({ applicationId: app(2) }));
    expect(await fake.clipboard.mock.calls[0]?.[0]).toBe(`${subject}\n\nDear Arjun,\n\nYou are through.`);
    expect(
      screen.getByText('Email copied for Arjun Menon. It was not sent: paste it into your own email.'),
    ).toBeTruthy();
    expect(screen.queryByText('Sent')).toBeNull();
    expect(fake.send).not.toHaveBeenCalled();
  });
});

describe('Scenario: Email failure', () => {
  it('Arjun’s row shows "Not delivered" and the others "Sent"', () => {
    const p = page();
    if (!p.decisions) throw new Error('fixture');
    p.decisions.advance = p.decisions.advance.map((r, i) => ({ ...r, delivery: i === 1 ? 'failed' : 'sent' }));
    show(p);
    const rows = within(screen.getByRole('region', { name: 'To 3 people' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Sara Al QahtaniDecision: advance to Round 2Sent',
      'Arjun MenonDecision: advance to Round 2Not delivered',
      'Huda Al MansooriDecision: advance to Round 2Sent',
    ]);
  });
});

describe('nobody to message', () => {
  it('says so and links back to the ranking', async () => {
    await act(async () => void show(page({ decisions: null })));
    expect(screen.getByText(/There is no one to message yet\./)).toBeTruthy();
  });
});

describe('Emails on the candidate’s profile', () => {
  it('says a failed read, with "Try again", never that nothing was sent', () => {
    render(
      <IntlProvider {...intl}>
        <EmailList emails="failed" retryHref="/app/candidates/c1?job=j1" />
      </IntlProvider>,
    );
    const block = screen.getByRole('region', { name: 'Emails' });
    expect(block.textContent).toContain('We could not load the emails. Try again.');
    expect(within(block).getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe(
      '/app/candidates/c1?job=j1',
    );
  });

  it('lists each email sent with what it was, when and where it stands, and never its subject or text', () => {
    render(
      <IntlProvider {...intl}>
        <EmailList
          retryHref="/app/candidates/c1?job=j1"
          emails={[
            { messageId: 'm2', kind: 'own', at: new Date('2026-11-19T09:00:00Z'), status: 'failed', sendAfter: null },
            {
              messageId: 'm1',
              kind: 'advance',
              at: new Date('2026-11-18T09:00:00Z'),
              status: 'sent',
              sendAfter: null,
            },
          ]}
        />
      </IntlProvider>,
    );
    const rows = within(screen.getByRole('region', { name: 'Emails' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Your own message · 19 November 2026Not delivered',
      'Decision: through to the next round · 18 November 2026Sent',
    ]);
  });
});

// AIV-P2-075: "When", and a scheduled email on the profile with its "Cancel".
describe('Scenario: Schedule for tomorrow', () => {
  it('"Tomorrow at 09:00, Gulf time" sends with when "tomorrow" and says when it goes', async () => {
    show(page());
    expect(await screen.findByText('Dear Sara,')).toBeTruthy();
    const when = screen.getByRole('radiogroup', { name: 'When' });
    expect(within(when).getByRole('radio', { name: 'Send now' })).toHaveProperty('checked', true);
    await userEvent.click(within(when).getByRole('radio', { name: 'Tomorrow at 09:00, Gulf time' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review and send' }));
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Send these emails?' })).getByRole('button', { name: 'Send' }),
    );
    expect(fake.send).toHaveBeenCalledWith(expect.objectContaining({ when: 'tomorrow', sendId: SEND }));
    expect(screen.getByRole('status').textContent).toBe(
      'Scheduled for tomorrow at 09:00, Gulf time. Until then you can cancel it on each candidate’s profile. Back to the ranking',
    );
    expect(screen.queryByRole('radiogroup', { name: 'When' })).toBeNull();
  });

  it('offers no "When" where Credalent sends no email', () => {
    show(page({ outbound: false }));
    expect(screen.queryByRole('radiogroup', { name: 'When' })).toBeNull();
  });
});

describe('Scenario: Cancel before it goes', () => {
  const scheduled = {
    messageId: 'm3',
    kind: 'advance' as const,
    at: new Date('2026-11-18T17:40:00Z'),
    status: 'scheduled' as const,
    sendAfter: new Date('2026-11-19T05:00:00Z'),
  };
  const list = (view: EmailListView) =>
    render(
      <IntlProvider {...intl}>
        <EmailList emails={[scheduled]} retryHref="/app/candidates/c1?job=j1" view={view} />
      </IntlProvider>,
    );

  it('reads "Scheduled for 19 Nov, 09:00 Gulf time" with a Cancel that names it', async () => {
    const onCancel = vi.fn(async () => undefined);
    list({ cancelling: null, outcome: null, heading: { current: null }, onCancel });
    const row = within(screen.getByRole('region', { name: 'Emails' })).getByRole('listitem');
    expect(row.textContent).toContain('Scheduled for 19 Nov, 09:00 Gulf time');
    await userEvent.click(
      within(row).getByRole('button', { name: 'Cancel the email scheduled for 19 Nov, 09:00 Gulf time' }),
    );
    expect(onCancel).toHaveBeenCalledWith('m3');
  });

  it('announces a cancel that went through', () => {
    list({ cancelling: null, outcome: 'cancelled', heading: { current: null }, onCancel: vi.fn() });
    expect(screen.getByRole('status').textContent).toBe('Cancelled. It will not be sent.');
  });

  it('says so when it could not be cancelled', () => {
    list({ cancelling: null, outcome: 'failed', heading: { current: null }, onCancel: vi.fn() });
    expect(screen.getByRole('alert').textContent).toBe(
      'It could not be cancelled: it may have gone already. Reload the page to see where it stands.',
    );
  });
});
