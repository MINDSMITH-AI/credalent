// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientView } from '@/features/decision-pack/domain/pack.ts';
import { simpleViewOf, type SendPage, type ShortlistRow } from '@/features/decision-pack/domain/send.ts';
import { useSendShortlistController } from '@/features/decision-pack/hooks/useSendShortlistController.ts';
import { SendShortlist } from '@/features/decision-pack/components/SendShortlist.tsx';

// AIV-P1-268: "Send the shortlist" with its controller; the server actions and the router are faked. The send, the
// undo and the reminder are proven against PostgreSQL in tests/integration/src/send-shortlist.test.ts. Synthetic cast
// only (personas.md, epic #958's mapping).
const fake = vi.hoisted(() => ({
  send: vi.fn(),
  undo: vi.fn(),
  revoke: vi.fn(),
  reissue: vi.fn(),
  copy: vi.fn(),
  preview: vi.fn(),
  page: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fake.refresh }) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  fake.preview.mockResolvedValue({ status: 'off' });
  fake.page.mockImplementation(async (draft: Draft) => serverView(draft));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const person = (
  n: number,
  name: string,
  match: number,
  verified: number,
  suggestion: ShortlistRow['suggestion'],
): ShortlistRow => ({
  candidateId: id(n),
  name,
  match,
  verified,
  atLevel: { met: 7, of: 11 },
  strengths: [],
  gap: null,
  suggestion,
  interviewers: [],
});
const ROWS = [
  person(1, 'Priya Nair', 82, 72, 'interview'),
  person(2, 'Daniel Novak', 75, 56, 'interview'),
  person(3, 'Hessa Al Mazrouei', 75, 52, 'interview'),
  person(4, 'Fatima Al Hammadi', 75, 49, 'verifyFirst'),
  person(5, 'Omar Haddad', 40, 20, 'moreEvidence'),
];
type Draft = { candidateIds: string[]; recommended: string[]; answerBy: string; note: string; recipientName: string };
/** The view the server's `previewShortlist` gives: each person backed as ranked, with 10 more points if claims hold. */
const serverView = ({ candidateIds, recommended, answerBy, note, recipientName }: Draft) => {
  const members = ROWS.filter((r) => candidateIds.includes(r.candidateId));
  return {
    workspace: 'Gulf Talent Partners',
    name: 'Shortlist',
    job: 'QA Automation Engineer',
    preparedAt: new Date('2026-12-05T07:20:00.000Z'),
    preparedFor: recipientName,
    note: note || null,
    decided: null,
    competencies: null,
    accent: 'ink',
    recommended,
    simple: simpleViewOf(
      { client: 'Falcon Pay', answerBy, recruiter: 'Layla Haddad', applicants: 21, location: 'Dubai' },
      members,
    ),
    members: members.map((m) => ({
      candidateId: m.candidateId,
      name: m.name,
      backedScore: m.match,
      upperBound: m.match + 10,
      summary: { status: 'unavailable', strengths: [], risks: [] },
      facts: null,
      decision: null,
      verified: m.verified,
      levels: null,
      questions: { status: 'not_suggested' },
    })),
  } as unknown as ClientView;
};
/** A person's tick in step 1, never their "Recommend … to the client" box (AIV-P1-471). */
const tickName = (name: string) => new RegExp(`^(?!Recommend ).*${name}`);
const tick = (name: string) => screen.getByRole('checkbox', { name: tickName(name) });
const page = (over: Partial<SendPage> = {}): SendPage => ({
  jobId: id(9),
  job: 'QA Automation Engineer',
  client: 'Falcon Pay',
  location: 'Dubai',
  applicants: 21,
  notAssessed: 0,
  interviewed: 0,
  inPack: 0,
  rows: ROWS,
  unscored: [],
  guide: true,
  decision: { state: 'none', packId: null, mayDecide: true },
  recipient: { name: 'Huda Client', email: 'huda@example.com' },
  answerBy: ['2026-12-08', '2026-12-09', '2026-12-11'],
  outbound: true,
  linkDays: 14,
  workspace: 'Gulf Talent Partners',
  sender: 'Layla Haddad',
  sent: null,
  earlier: [],
  ...over,
});

function Harness({ value }: { value: SendPage }) {
  const view = useSendShortlistController(value, {
    sendShortlist: fake.send,
    previewShortlist: fake.page,
    previewShortlistEmail: fake.preview,
    undoSend: fake.undo,
    revokeClientLink: fake.revoke,
    reissueClientLink: fake.reissue,
    copy: fake.copy,
  });
  return (
    <SendShortlist
      page={value}
      view={view}
      branding={{ name: 'Gulf Talent Partners', logoSrc: null, accent: 'ink', brandColor: null, onBrand: null }}
    />
  );
}
const show = (value = page()) =>
  render(
    <IntlProvider {...intl}>
      <Harness value={value} />
    </IntlProvider>,
  );

/** "Send to {name}" opens the preview-confirm card (AIV-P1-477); its own button sends. */
async function sendTo(name: string) {
  await userEvent.click(screen.getByRole('button', { name: `Send to ${name}` }));
  const card = screen.getByRole('dialog', { name: `Preview: send the shortlist to ${name}` });
  await userEvent.type(
    within(card).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
    'Client review',
  );
  await userEvent.click(within(card).getByRole('button', { name: `Send to ${name}` }));
}

describe('Feature: Send the shortlist to the client in Simple mode', () => {
  it('Scenario: The three steps, ticked by the Interview suggestion', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Send the shortlist to Falcon Pay' })).toBeTruthy();
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei'])
      expect(tick(name)).toHaveProperty('checked', true);
    expect(tick('Fatima Al Hammadi')).toHaveProperty('checked', false);
    expect(tick('Fatima Al Hammadi').closest('li')?.textContent).toContain('Verify first');
    // Lower-ranked people stay reachable.
    expect(screen.queryByRole('checkbox', { name: tickName('Omar Haddad') })).toBeNull();
    expect(screen.getByText('Hiring owner on this job')).toBeTruthy();
    expect(screen.getByText('Huda Client')).toBeTruthy();
    const days = within(screen.getByRole('radiogroup', { name: 'Ask for an answer by' })).getAllByRole('radio');
    expect(days.map((d) => d.closest('label')?.textContent)).toEqual(['Tue 8 Dec', 'Wed 9 Dec', 'Fri 11 Dec']);
    // One way to send, so it reads as text, not a one-option control (AIV-P1-389, C-40).
    expect(screen.queryByRole('radiogroup', { name: 'Send as' })).toBeNull();
    expect(screen.getByText('Secure link')).toBeTruthy();
    // The only address on the page is the recipient's: no candidate contact detail.
    expect(document.body.textContent?.match(/@example\.com/g)).toHaveLength(1);
  });

  it('"Show everyone" lists the rest, unticked', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone (5)' }));
    expect(tick('Omar Haddad')).toHaveProperty('checked', false);
  });

  it('Scenario: Nothing is shared until she sends: the preview shows the three and the note, and calls nothing', async () => {
    fake.send.mockResolvedValue({ status: 'sent', links: [] });
    show();
    const note = 'Hi Huda, here are the 3 strongest of 21 for the QA role. One click on each tells me who to book.';
    await userEvent.type(screen.getByRole('textbox', { name: 'Your note to the client' }), note);
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview as Huda Client' });
    expect(dialog.textContent).toContain(note);
    // AIV-P1-551: the client's report; "Review" opens a person's details.
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Review Priya Nair' }));
    for (const text of [
      'Priya Nair',
      '82 of 100',
      '72% confirmed by a second source',
      'Daniel Novak',
      'Hessa Al Mazrouei',
    ])
      expect(dialog.textContent).toContain(text);
    expect(dialog.textContent).not.toContain('Fatima');
    expect(fake.send).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await sendTo('Huda Client');
    expect(fake.send).toHaveBeenCalledExactlyOnceWith({
      jobId: id(9),
      candidateIds: [id(1), id(2), id(3)],
      recommended: [],
      recipients: [{ name: 'Huda Client', email: 'huda@example.com' }],
      answerBy: '2026-12-08',
      remind: true,
      note,
      reason: 'Client review',
    });
    expect(fake.refresh).toHaveBeenCalled();
  });

  // SAFETY: mutation check: drew the dialog from the page's own rows again -> this test failed ("No claim increase")
  it('Scenario: R27 The preview is what the client sees (AIV-P1-801)', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview as Huda Client' });
    for (const [backed, upTo] of [
      [82, 92],
      [75, 85],
    ])
      expect(
        (
          await within(dialog).findAllByRole('img', {
            name: `${backed} of 100 backed by evidence · up to ${upTo} if claims hold`,
          })
        ).length,
      ).toBeGreaterThan(0);
    expect(dialog.textContent).not.toContain('No claim increase');
    // The draft as it stands, asked of the server; nothing is sent by looking.
    expect(fake.page).toHaveBeenCalledExactlyOnceWith({
      jobId: id(9),
      candidateIds: [id(1), id(2), id(3)],
      recommended: [],
      answerBy: '2026-12-08',
      note: '',
      recipientName: 'Huda Client',
    });
    expect(fake.send).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the `asked === previews.current` test -> this test failed (Hessa was back)
  it('R27: an earlier draft’s page answering late never replaces the one asked for last', async () => {
    const late = Promise.withResolvers<ClientView>();
    fake.page.mockReturnValueOnce(late.promise);
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    const first = fake.page.mock.calls[0]?.[0] as Draft;
    await userEvent.keyboard('{Escape}');
    await userEvent.click(tick('Hessa Al Mazrouei'));
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview as Huda Client' });
    await within(dialog).findByRole('button', { name: 'Review Priya Nair' });
    await act(async () => late.resolve(serverView(first)));
    expect(dialog.textContent).not.toContain('Hessa Al Mazrouei');
  });

  it('R27: a preview that could not be made says so, never an older or guessed page', async () => {
    fake.page.mockResolvedValue(null);
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview as Huda Client' });
    expect((await within(dialog).findByRole('alert')).textContent).toContain('could not be shown');
    expect(dialog.textContent).not.toContain('Priya Nair');
  });

  it('Scenario: R30 The picker shows what the interviewer recommended, and the person can still be chosen', async () => {
    const daniel = {
      ...person(2, 'Daniel Novak', 75, 56, 'verifyFirst'),
      interviewers: [] as ShortlistRow['interviewers'],
    };
    daniel.interviewers = [{ round: 1, roundName: null, recommendation: 'not_recommended' }];
    show(page({ rows: [daniel] }));
    expect(tick('Daniel Novak').closest('li')?.textContent).toContain(
      'Round 1 interviewer: Do not recommend for Round 2',
    );
    await userEvent.click(tick('Daniel Novak'));
    expect(tick('Daniel Novak')).toHaveProperty('checked', true);
  });

  it('Scenario: R29 No errors before I type: a field says what it lacks once it is left', async () => {
    show(page({ recipient: null }));
    const email = screen.getByRole('textbox', { name: 'Email' });
    expect(screen.queryByText('Enter their name.')).toBeNull();
    expect(screen.queryByText('Enter a valid email address.')).toBeNull();
    expect(email.getAttribute('aria-invalid')).toBeNull();
    // Send is off, and says why without an error.
    await userEvent.click(tick('Priya Nair'));
    await userEvent.click(tick('Priya Nair'));
    const send = screen.getByRole('button', { name: 'Send to the client' });
    expect(send).toHaveProperty('disabled', true);
    expect(document.getElementById(send.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Enter a name and a valid email for everyone who gets it.',
    );
    await userEvent.type(email, 'huda@');
    expect(screen.queryByText('Enter a valid email address.')).toBeNull();
    await userEvent.tab();
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.queryByText('Enter their name.')).toBeNull();
  });

  it('"Preview as" with nobody ticked still counts the scoring guide\'s competencies, never 0', async () => {
    show(page({ rows: ROWS.map((r) => ({ ...r, suggestion: 'maybe' as const })) }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    expect(screen.getByRole('dialog', { name: 'Preview as Huda Client' }).textContent).toContain('the 11 competencies');
  });

  // AIV-P1-551: the card shows the invitation email as it leaves, rendered by the server from the real template.
  it('Scenario: The send card previews the branded email, desktop or mobile, and only Confirm sends', async () => {
    fake.send.mockResolvedValue({ status: 'sent', links: [] });
    fake.preview.mockResolvedValue({
      status: 'ready',
      email: {
        subject: 'Shortlist ready for your decision: QA Automation Engineer',
        html: '<html><body><h1>QA Automation Engineer</h1></body></html>',
        text: 'Hello Huda Client,',
      },
    });
    show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your note to the client' }), 'Three strong people.');
    await userEvent.click(screen.getByRole('button', { name: 'Send to Huda Client' }));
    const card = screen.getByRole('dialog', { name: 'Preview: send the shortlist to Huda Client' });
    expect(fake.preview).toHaveBeenCalledExactlyOnceWith({
      jobId: id(9),
      candidateIds: [id(1), id(2), id(3)],
      recipientName: 'Huda Client',
    });
    const email = await within(card).findByRole('region', { name: 'The email' });
    expect(email.textContent).toContain('huda@example.com');
    expect(email.textContent).toContain('Shortlist ready for your decision: QA Automation Engineer');
    const frame = within(email).getByTitle(/^Email preview:/);
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain('<h1>QA Automation Engineer</h1>');
    expect(fake.send).not.toHaveBeenCalled();
    await userEvent.type(within(card).getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'Review');
    await userEvent.click(within(card).getByRole('button', { name: 'Send to Huda Client' }));
    expect(fake.send).toHaveBeenCalledOnce();
  });

  it('where email does not leave (OUTBOUND off), no email is previewed', async () => {
    show(page({ outbound: false }));
    await userEvent.click(screen.getByRole('button', { name: 'Send to Huda Client' }));
    expect(fake.preview).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'The email' })).toBeNull();
  });

  // AIV-P1-471: "Recommended" only from the recruiter's choice, and only for someone ticked.
  it('Scenario: "Recommend to the client" is off by default, shows in the preview and is sent for ticked people only', async () => {
    fake.send.mockResolvedValue({ status: 'sent', links: [] });
    show();
    const daniel = screen.getByRole('checkbox', { name: 'Recommend Daniel Novak to the client' }) as HTMLInputElement;
    expect(daniel.checked).toBe(false);
    await userEvent.click(daniel);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Recommend Hessa Al Mazrouei to the client' }));
    // Unticking Hessa takes her recommendation with her.
    await userEvent.click(tick('Hessa Al Mazrouei'));
    expect(screen.queryByRole('checkbox', { name: 'Recommend Hessa Al Mazrouei to the client' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Preview as Huda Client' }));
    // AIV-P1-551: one row per person, the recommended first with its chip; nobody else is marked.
    const dialog = within(screen.getByRole('dialog', { name: 'Preview as Huda Client' }));
    await dialog.findByRole('button', { name: 'Review Daniel Novak' });
    expect(
      dialog.getAllByRole('button', { name: /^Review (?!feedback)/ }).map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Review Daniel Novak', 'Review Priya Nair']);
    expect(dialog.getAllByText('Recommended')).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    await sendTo('Huda Client');
    expect(fake.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ candidateIds: [id(1), id(2)], recommended: [id(2)] }),
    );
  });

  it('Scenario Outline: no candidate in the Interview bucket: nobody is ticked and Send stays disabled', async () => {
    show(page({ rows: ROWS.slice(3) }));
    const send = screen.getByRole('button', { name: 'Send to Huda Client' });
    expect(send).toHaveProperty('disabled', true);
    expect(screen.getByText('Tick at least one person to send the shortlist.')).toBeTruthy();
    await userEvent.click(tick('Fatima Al Hammadi'));
    expect(send).toHaveProperty('disabled', false);
  });

  it('Scenario: AIV-P1-329 no one at Interview: the top says so, steps 2 and 3 are hidden, the reason sits by Send', async () => {
    show(page({ rows: ROWS.slice(3) }));
    expect(screen.getByRole('heading', { name: 'Decision' })).toBeTruthy();
    expect(screen.getByText('No decision recorded yet')).toBeTruthy();
    expect(screen.getByText('No one is at Interview yet.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Who gets it' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send to Huda Client' }).getAttribute('aria-describedby')).toBe(
      'send-off',
    );
    await userEvent.click(tick('Fatima Al Hammadi'));
    expect(screen.getByRole('heading', { name: 'Who gets it' })).toBeTruthy();
  });

  it('Scenario: AIV-P1-329 no approved scoring guide: says to approve it first, links to it, shows no form', () => {
    show(page({ guide: false, rows: [] }));
    expect(screen.getByRole('link', { name: 'Open the scoring guide' }).getAttribute('href')).toBe(
      `/app/jobs/${id(9)}/rubric`,
    );
    expect(screen.queryByRole('button', { name: /Send to/ })).toBeNull();
  });

  it('Scenario: AIV-P1-329 decision state: "Record decision" opens the pack; a recorded decision says who and when', () => {
    show(page({ decision: { state: 'none', packId: id(7), mayDecide: true } }));
    expect(screen.getByRole('link', { name: 'Record decision' }).getAttribute('href')).toContain(id(7));
    cleanup();
    show(
      page({
        decision: { state: 'recorded', packId: id(7), by: 'Layla Haddad', at: new Date('2026-12-05T08:00:00Z') },
      }),
    );
    expect(screen.getByText(/Decisions recorded by Layla Haddad on 5 December 2026/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Record decision' })).toBeNull();
  });

  it('Scenario: AIV-P1-329 a reader who may not record is not offered "Record decision"', () => {
    show(page({ decision: { state: 'none', packId: id(7), mayDecide: false } }));
    expect(screen.queryByRole('link', { name: 'Record decision' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open decision pack' }).getAttribute('href')).toContain(id(7));
  });

  it('Scenario: AIV-P1-329 no pack yet: the top says where a decision is recorded, with no link', () => {
    show(page());
    expect(screen.getByText(/A decision is recorded on a decision pack/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Record decision' })).toBeNull();
  });

  it('Scenario: AIV-P1-329 after a send, "no one is at Interview" is not shown', () => {
    const sharedAt = new Date();
    show(
      page({
        rows: ROWS.slice(3),
        sent: {
          packId: id(20),
          client: 'Huda Client',
          sharedAt,
          today: true,
          undoUntil: null,
          openedAt: null,
          decided: 0,
          of: 1,
          interviews: 0,
          links: [{ shareId: id(21), client: 'Huda Client' }],
        },
      }),
    );
    expect(screen.queryByText('No one is at Interview yet.')).toBeNull();
  });

  // AIV-P1-477: Send stays disabled until every recipient has a name and a valid email; each field says what it lacks.
  it('Scenario: Send stays disabled without a recipient', async () => {
    show(page({ recipient: null }));
    expect(screen.getByText('This job has no client contact yet. Enter who should get the shortlist.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send to the client' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: /Name/ }), 'QA Client Two');
    await userEvent.type(screen.getByRole('textbox', { name: /Email/ }), 'qa-client2@example');
    expect((screen.getByRole('button', { name: 'Send to QA Client Two' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: /Email/ }), '.com');
    expect((screen.getByRole('button', { name: 'Send to QA Client Two' }) as HTMLButtonElement).disabled).toBe(false);
    expect(fake.send).not.toHaveBeenCalled();
  });

  // AIV-P1-477: nothing reaches a client by one click.
  it('Scenario: Sending needs a confirm, then each link can be copied', async () => {
    fake.send.mockResolvedValue({
      status: 'sent',
      links: [{ client: 'Huda Client', url: 'https://credalent.example/share/t1' }],
    });
    fake.copy.mockResolvedValue(undefined);
    const { rerender } = show();
    await userEvent.click(screen.getByRole('button', { name: 'Send to Huda Client' }));
    const card = screen.getByRole('dialog', { name: 'Preview: send the shortlist to Huda Client' });
    for (const text of [
      'Nothing changes until you confirm.',
      '3 people: Priya Nair, Daniel Novak, Hessa Al Mazrouei',
      'To: huda@example.com',
      'working for 14 days',
    ])
      expect(card.textContent).toContain(text);
    expect(fake.send).not.toHaveBeenCalled();
    // AIV-P1-517 "The send waits for a reason".
    const confirm = within(card).getByRole('button', { name: 'Send to Huda Client' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.type(
      within(card).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
      'Client review',
    );
    await userEvent.click(confirm);
    expect(fake.send).toHaveBeenCalledOnce();
    // The refresh brings the send in, as the server renders it.
    rerender(
      <IntlProvider {...intl}>
        <Harness
          value={page({
            sent: {
              packId: id(20),
              client: 'Huda Client',
              sharedAt: new Date(),
              today: true,
              undoUntil: null,
              openedAt: null,
              decided: 0,
              of: 3,
              interviews: 0,
              links: [{ shareId: id(21), client: 'Huda Client' }],
            },
          })}
        />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Copy the link for Huda Client' }));
    expect(fake.copy).toHaveBeenCalledExactlyOnceWith('https://credalent.example/share/t1');
    expect(screen.getByRole('button', { name: 'Copy the link for Huda Client' }).textContent).toBe('Copied');
  });

  it('Scenario Outline: the send fails: nothing was sent, and "Try again" sends again', async () => {
    fake.send.mockResolvedValue({ status: 'error', error: 'failed' });
    show();
    await sendTo('Huda Client');
    expect(screen.getByRole('alert').textContent).toContain('That did not go through.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: /Preview: send the shortlist/ })).getByRole('button', {
        name: 'Send to Huda Client',
      }),
    );
    expect(fake.send).toHaveBeenCalledTimes(2);
  });

  it('Scenario: Undo send within 30 seconds, then "Revoke link"', async () => {
    const sharedAt = new Date();
    const sent = {
      packId: id(20),
      client: 'Huda Client',
      sharedAt,
      today: true,
      undoUntil: new Date(sharedAt.getTime() + 30_000),
      openedAt: null,
      decided: 0,
      of: 3,
      interviews: 0,
      links: [{ shareId: id(21), client: 'Huda Client' }],
    };
    fake.undo.mockResolvedValue('undone');
    show(page({ sent }));
    expect(
      screen.getByRole('heading', { name: 'Sent. We will tell you the moment Huda Client answers.' }),
    ).toBeTruthy();
    const steps = screen.getByRole('list', { name: 'Progress' }).textContent;
    for (const text of ['Sent', 'Opened', 'Not yet', 'Decided', '0 of 3', 'Interviews booked', '0'])
      expect(steps).toContain(text);
    expect(screen.queryByRole('button', { name: /Revoke link/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Undo send' }));
    expect(fake.undo).toHaveBeenCalledExactlyOnceWith({ jobId: id(9), packId: id(20) });
    expect(screen.getByText('Taken back. The links no longer open and no email was sent.')).toBeTruthy();
  });

  it('past the window, "Revoke link" replaces "Undo send"', () => {
    const sharedAt = new Date(Date.now() - 60_000);
    show(
      page({
        sent: {
          packId: id(20),
          client: 'Huda Client',
          sharedAt,
          today: true,
          undoUntil: null,
          openedAt: null,
          decided: 0,
          of: 3,
          interviews: 0,
          links: [{ shareId: id(21), client: 'Huda Client' }],
        },
      }),
    );
    expect(screen.queryByRole('button', { name: 'Undo send' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Revoke link for Huda Client' })).toBeTruthy();
  });

  // AIV-P1-477: nobody drops off "Who goes in" without a word.
  it('Scenario: Unscored people are shown with a reason', () => {
    show(page({ unscored: [{ candidateId: id(7), name: 'Daniel Novak', noEvidence: false }] }));
    const list = screen.getByRole('list', { name: 'Not scored yet' });
    expect(list.textContent).toBe('Daniel Novak · Not assessed yet: assess them fully first');
    expect(within(list).queryByRole('checkbox')).toBeNull();
  });

  // AIV-P1-477: Karim's Round 1 is done: the panel says so and links to the ranking.
  it('AIV-P1-689: interviewed and already in a pack reads "1 in a decision pack", never "add them"', () => {
    show(page({ rows: [person(5, 'Omar Haddad', 40, 20, 'moreEvidence')], inPack: 1 }));
    expect(screen.getByText(/1 in a decision pack\./)).toBeTruthy();
    expect(screen.queryByText(/add them to a decision pack/)).toBeNull();
  });

  it('Scenario: The Decision panel counts interviewed people', () => {
    show(page({ rows: [person(5, 'Omar Haddad', 40, 20, 'moreEvidence')], interviewed: 1 }));
    expect(screen.getByText(/1 interviewed: add them to a decision pack\./)).toBeTruthy();
    expect(screen.queryByText(/No one is at Interview yet/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the ranking' }).getAttribute('href')).toBe(
      `/app/jobs/${id(9)}/candidates?stage=interview`,
    );
  });

  // AIV-P1-477: a bounced email need not end the client step.
  it('Scenario: Issue a new link after a confirm, and copy it', async () => {
    fake.reissue.mockResolvedValue('https://credalent.example/share/t2');
    show(
      page({
        sent: {
          packId: id(20),
          client: 'Huda Client',
          sharedAt: new Date(Date.now() - 60_000),
          today: true,
          undoUntil: null,
          openedAt: null,
          decided: 0,
          of: 3,
          interviews: 0,
          links: [{ shareId: id(21), client: 'Huda Client' }],
        },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Issue a new link for Huda Client' }));
    const card = screen.getByRole('dialog', { name: 'Preview: issue a new link for Huda Client' });
    expect(card.textContent).toContain('The old link stops working at once.');
    expect(fake.reissue).not.toHaveBeenCalled();
    await userEvent.type(
      within(card).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
      'Client lost the email',
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Issue a new link' }));
    expect(fake.reissue).toHaveBeenCalledExactlyOnceWith({
      jobId: id(9),
      packId: id(20),
      shareId: id(21),
      reason: 'Client lost the email',
    });
    expect((screen.getByRole('textbox', { name: 'Link to send to Huda Client' }) as HTMLInputElement).value).toBe(
      'https://credalent.example/share/t2',
    );
  });
});
