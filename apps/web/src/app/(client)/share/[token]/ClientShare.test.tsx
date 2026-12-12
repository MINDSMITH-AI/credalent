// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClientView } from '@/features/decision-pack/domain/pack.ts';
import { ClientShare } from './ClientShare.tsx';

// AIV-P1-269: the client’s shortlist page in Simple mode with its controller; the send is faked. Storing, once per
// link, and that nothing moves a stage are proven against PostgreSQL in tests/integration/src/client-share.test.ts.
// Synthetic cast only (personas.md, epic #958's mapping).
const fake = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@/features/decision-pack/services/clientDecisions.ts', () => ({ sendClientDecisions: fake.send }));
vi.mock('next/image', () => ({ default: () => null }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const TOKEN = 'a'.repeat(43);
const person = (n: number, name: string, match: number, verified: number, met: number, gap: string) => ({
  candidateId: id(n),
  name,
  match,
  verified,
  atLevel: { met, of: 11 },
  strengths: [
    { name: 'Automated test suites', source: 'proven' as const },
    { name: 'CI test runs', source: 'cv' as const },
  ],
  gap,
});
const MEMBERS = [
  person(1, 'Priya Nair', 82, 72, 7, 'Test data'),
  person(2, 'Daniel Novak', 75, 56, 6, 'API and SQL'),
  person(3, 'Hessa Al Mazrouei', 75, 52, 7, 'Test data'),
];
const view = (over: Partial<ClientView['simple']> | null = {}) =>
  ({
    workspace: 'Gulf Talent Partners',
    name: 'Shortlist for Falcon Pay, 5 Dec',
    job: 'QA Automation Engineer',
    preparedAt: new Date('2026-12-05T07:20:00.000Z'),
    preparedFor: 'Falcon Pay',
    note: 'Hi Huda, here are the 3 strongest of 21 for the QA role.',
    decided: null,
    competencies: null,
    counts: { cvsRead: 21, assessed: 21, asOf: new Date('2026-12-05T07:20:00.000Z') },
    accent: 'ink',
    members: MEMBERS.map((m) => ({
      candidateId: m.candidateId,
      name: m.name,
      backedScore: m.match,
      upperBound: m.match,
      levels: null,
      summary: { status: 'preparing' },
      facts: null,
      decision: null,
      questions: { status: 'not_suggested' },
    })),
    ...(over && {
      simple: {
        client: 'Falcon Pay',
        answerBy: '2026-12-08',
        recruiter: 'Layla Haddad',
        applicants: 21,
        location: 'Dubai',
        members: MEMBERS,
        ...over,
      },
    }),
  }) as unknown as ClientView;

const show = (value = view(), sent = { respondedAt: null as Date | null, responses: [] as never[] }, decided = false) =>
  render(
    <IntlProvider {...intl}>
      <ClientShare
        token={TOKEN}
        view={value}
        share={{ sharedAt: new Date('2026-12-05T07:20:00.000Z'), expiresAt: new Date('2026-12-19T07:20:00.000Z') }}
        sent={sent}
        decided={decided}
      />
    </IntlProvider>,
  );
const card = (name: string) => screen.getByRole('article', { name });
/** Each card's name and badge, in page order (AIV-P1-471). */
const badges = () =>
  screen
    .getAllByRole('article')
    .map(
      (a) =>
        `${a.querySelector('h2')?.textContent}: ${within(a).getByText(/^(?:Recommended|Option \d+)$/).textContent}`,
    );
const answer = (name: string, choice: string) =>
  within(screen.getByRole('radiogroup', { name: `Your answer for ${name}` })).getByRole('radio', { name: choice });

describe('Feature: The client’s shortlist page in Simple mode', () => {
  it('Scenario: The branded page shows the note, the cards and what the numbers mean, and no contact detail', () => {
    show();
    const header = screen.getByRole('banner');
    expect(header.textContent).toContain('Gulf Talent Partners');
    expect(header.textContent).toContain('Shortlist for Falcon Pay');
    expect(header.textContent).toContain('Answer by Tue 8 Dec');
    expect(screen.getByText('QA Automation Engineer · Dubai')).toBeTruthy();
    // AIV-P1-515: K-Shortlist's title and line; the count of applicants under them.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your shortlist: 3 candidates');
    expect(
      screen.getByText('Each score shows what is backed by evidence. Choose Interview, Not now or Question.'),
    ).toBeTruthy();
    expect(screen.getByText('3 people on this shortlist, from 21 applicants')).toBeTruthy();
    expect(screen.getByText('Layla Haddad, your recruiter')).toBeTruthy();
    expect(screen.getByText('Hi Huda, here are the 3 strongest of 21 for the QA role.')).toBeTruthy();
    const priya = card('Priya Nair');
    expect(priya.textContent).toContain('Option 1');
    expect(within(priya).getByRole('img', { name: '82 of 100 backed by evidence' })).toBeTruthy();
    for (const text of ['72% verified', '7 of 11 competencies at your level', 'Automated test suites, inspected'])
      expect(priya.textContent).toContain(text);
    expect(priya.textContent).toContain('CI test runs, from the CV');
    expect(priya.textContent).toContain('Test data below what the job needs');
    expect(card('Daniel Novak').textContent).toContain('Option 2');
    expect(document.body.textContent).toContain('What a CV says without evidence counts zero.');
    expect(document.body.textContent).toContain('People decide, nobody is rejected automatically.');
    expect(document.body.textContent).toContain(
      'Contact details are shared only after you choose Interview and the candidate agrees to the introduction.',
    );
    expect(document.body.textContent).not.toContain('@');
  });

  it('Scenario: Answers are recorded: Interview, Not now and a Question with its text, sent once', async () => {
    fake.send.mockResolvedValue({ status: 'sent', respondedAt: new Date('2026-12-06T08:00:00.000Z') });
    show();
    expect(document.body.textContent).toContain('0 of 3 decided');
    await userEvent.click(answer('Priya Nair', 'Interview'));
    await userEvent.click(answer('Daniel Novak', 'Not now'));
    await userEvent.click(answer('Hessa Al Mazrouei', 'Question'));
    expect(document.body.textContent).toContain('2 of 3 decided');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your question about Hessa Al Mazrouei' }),
      'Has she led a payments test plan?',
    );
    expect(document.body.textContent).toContain('3 of 3 decided');
    await userEvent.click(screen.getByRole('button', { name: 'Send my answers to Layla' }));
    // AIV-P1-515: the answers are shown first; nothing is sent until "Send my choices".
    // SAFETY: mutation check: the footer button called onConfirm, not onSend -> this test failed (sent before the confirm)
    expect(fake.send).not.toHaveBeenCalled();
    const confirm = screen.getByRole('region', { name: 'Your answers' });
    expect(
      within(confirm)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Priya Nair: Interview', 'Daniel Novak: Not now', 'Hessa Al Mazrouei: Question']);
    expect(confirm.textContent).toContain('No candidate is contacted by sending them.');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send my choices' }));
    expect(fake.send).toHaveBeenCalledExactlyOnceWith({
      token: TOKEN,
      responses: [
        { candidateId: id(1), choice: 'interview', willJoin: false, times: [] },
        { candidateId: id(2), choice: 'hold' },
        { candidateId: id(3), choice: 'question', feedback: 'Has she led a payments test plan?' },
      ],
    });
    expect(screen.getByText('Sent. Thank you, Layla Haddad will be in touch.')).toBeTruthy();
    expect(answer('Priya Nair', 'Interview').matches(':disabled')).toBe(true);
  });

  // AIV-P1-515: what is confirmed is what is sent: the answers cannot change while the confirm is open, focus moves
  // to the confirm and back to the send button on "Change answers" (WCAG 2.4.3).
  // SAFETY: mutation check: dropped `|| choices.confirming` from ClientPage's readOnly -> this test failed (radio enabled)
  it('Scenario: While the answers are shown to confirm, they cannot change; Change answers returns focus', async () => {
    show();
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei'])
      await userEvent.click(answer(name, 'Interview'));
    const send = screen.getByRole('button', { name: 'Send my answers to Layla' });
    await userEvent.click(send);
    expect(document.activeElement?.textContent).toBe('Your answers');
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei'])
      expect(answer(name, 'Not now').matches(':disabled')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Change answers' }));
    expect(document.activeElement).toBe(send);
    expect(answer('Priya Nair', 'Not now').matches(':disabled')).toBe(false);
    expect(fake.send).not.toHaveBeenCalled();
  });

  it('Scenario Outline: with only 2 of 3 decided, the page asks for the third and nothing is sent', async () => {
    show();
    await userEvent.click(answer('Priya Nair', 'Interview'));
    await userEvent.click(answer('Daniel Novak', 'Not now'));
    await userEvent.click(screen.getByRole('button', { name: 'Send my answers to Layla' }));
    expect(screen.getByRole('alert').textContent).toContain('2 of 3 decided');
    expect(fake.send).not.toHaveBeenCalled();
  });

  it('Scenario Outline: "Question" with no text asks for the text and nothing is sent', async () => {
    show();
    await userEvent.click(answer('Priya Nair', 'Interview'));
    await userEvent.click(answer('Daniel Novak', 'Not now'));
    await userEvent.click(answer('Hessa Al Mazrouei', 'Question'));
    await userEvent.click(screen.getByRole('button', { name: 'Send my answers to Layla' }));
    // Said in the footer’s alert, and beside the field.
    expect(screen.getByRole('alert').textContent).toBe('Write your question, or choose another answer.');
    expect(screen.getAllByText('Write your question, or choose another answer.')).toHaveLength(2);
    expect(fake.send).not.toHaveBeenCalled();
  });

  it('Scenario Outline: the 11th send in a minute is refused as too many tries', async () => {
    fake.send.mockResolvedValue({ status: 'limited' });
    show();
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei'])
      await userEvent.click(answer(name, 'Interview'));
    await userEvent.click(screen.getByRole('button', { name: 'Send my answers to Layla' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send my choices' }));
    expect(screen.getByRole('alert').textContent).toContain('Too many tries from this link.');
  });

  it('Scenario Outline: an already answered link shows the answers read-only', () => {
    show(view(), {
      respondedAt: new Date('2026-12-06T08:00:00.000Z'),
      responses: [
        { candidateId: id(1), choice: 'interview', feedback: null },
        { candidateId: id(2), choice: 'hold', feedback: null },
        { candidateId: id(3), choice: 'question', feedback: 'Has she led a payments test plan?' },
      ] as never[],
    });
    expect(answer('Daniel Novak', 'Not now')).toHaveProperty('checked', true);
    expect(answer('Daniel Novak', 'Not now').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: /Send my answers/ })).toBeNull();
  });

  // AIV-P1-291 Scenario: The share page shows the logo; with none stored, the letter placeholder.
  it.each([false, true])('the header shows the logo stored with the link, served through it (decided: %s)', (done) => {
    show({ ...view(), logoFileId: '0190d4a2-0000-7000-8000-000000001291' }, undefined, done);
    const logo = screen.getAllByRole('img', { name: 'Gulf Talent Partners logo' })[0];
    expect(logo?.tagName).toBe('IMG');
    expect(logo?.getAttribute('src')).toBe(`/share/${TOKEN}/logo`);
  });

  it('with no logo stored with the link, the header shows the initials', () => {
    show();
    const tile = screen.getAllByRole('img', { name: 'Gulf Talent Partners logo' })[0];
    expect(tile?.tagName).toBe('SPAN');
    expect(tile?.textContent).toBe('GT');
  });

  // SAFETY: mutation check: dropped `renderChoice={() => null}` from ClientPack’s decided branch -> this test failed (the
  // disabled hiring-owner choice form was drawn)
  it('a decided pack (AIV-P1-218): the recipient reviews, with no answer or choice form and nothing to send', () => {
    show(view(), { respondedAt: null, responses: [] }, true);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
  });

  it('Scenario: A link shared before answer-by dates shows no "Answer by" and every other section', () => {
    show(view(null));
    expect(document.body.textContent).not.toContain('Answer by');
    expect(screen.getByText('3 people on this shortlist')).toBeTruthy();
    const side = screen.getByRole('heading', { name: 'Side by side' }).parentElement as HTMLElement;
    // AIV-P1-328: each row reads "82 of 100", never "82%".
    expect(side.textContent).toContain('82 of 100');
    expect(side.textContent).not.toMatch(/\d%/);
    expect(screen.getByRole('heading', { name: 'What the numbers mean' })).toBeTruthy();
    expect(card('Priya Nair').textContent).toContain('Verified share not yet available');
  });
});

// AIV-P1-471: the client view says only what is true.
describe('Feature: The client view says only what is true', () => {
  // SAFETY: mutation check: restored `index === 0` for the badge in ClientPage -> this test failed (Priya "Recommended")
  it('Scenario: Nobody is "Recommended" unless the recruiter says so', () => {
    show();
    expect(badges()).toEqual(['Priya Nair: Option 1', 'Daniel Novak: Option 2', 'Hessa Al Mazrouei: Option 3']);
    expect(document.body.textContent).not.toContain('Recommended');
  });

  it('Scenario: "Recommended" follows the recruiter\'s choice, listed first', () => {
    show({ ...view(), recommended: [id(2)] } as ClientView);
    expect(badges()).toEqual(['Daniel Novak: Recommended', 'Priya Nair: Option 2', 'Hessa Al Mazrouei: Option 3']);
  });

  it('Scenario: A competency backed only by a scorecard is not called inspected', () => {
    const interviewed = MEMBERS.map((m, i) =>
      i === 0
        ? { ...m, strengths: [{ name: 'Set product strategy', source: 'interview' as const }], interview: true }
        : m,
    );
    show(view({ members: interviewed }));
    expect(card('Priya Nair').textContent).toContain('Set product strategy, shown in interview');
    expect(card('Priya Nair').textContent).not.toContain('inspected');
    expect(document.body.textContent).toContain('counting work we could inspect and what interviewers saw');
    expect(document.body.textContent).not.toContain('counting only work we could inspect');
  });

  it('Scenario: The headline does not judge people who were not assessed', () => {
    show(view({ members: MEMBERS.slice(0, 1), applicants: 4, notAssessed: 3 }));
    expect(screen.getByText('1 person on this shortlist, from 4 applicants · 3 not assessed yet')).toBeTruthy();
    expect(document.body.textContent).not.toContain('worth interviewing');
  });
});
