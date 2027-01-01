// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { brandForeground, contrastRatio } from '@credalent/workspaces';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ClientLinkLocked } from '@/features/decision-pack/components/ClientPack.tsx';
import { clientBrand, type ClientBrand } from '@/features/decision-pack/domain/client.ts';
import { clientViewFrom, type ClientView } from '@/features/decision-pack/domain/pack.ts';
import { shareMessages } from '../../shareMessages.ts';
import { ClientShare } from './ClientShare.tsx';

// AIV-P1-269, AIV-P1-551: the client's shortlist, the agency-branded report, with its controller; the send is faked.
// Storing, once per link, and that nothing moves a stage are proven against PostgreSQL in
// tests/integration/src/client-share.test.ts; axe runs on this page in tests/e2e/src/client-share.spec.ts.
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
    competencies: [
      { competencyId: id(50), name: 'Automated test suites', weightPercent: 60, needed: 3, required: true },
      { competencyId: id(51), name: 'Test data', weightPercent: 40, needed: 2, required: false },
    ],
    counts: { cvsRead: 21, assessed: 21, asOf: new Date('2026-12-05T07:20:00.000Z') },
    accent: 'ink',
    members: MEMBERS.map((m, i) => ({
      candidateId: m.candidateId,
      name: m.name,
      backedScore: m.match,
      // Priya's claims could take her to 90; the others have none.
      upperBound: i === 0 ? 90 : m.match,
      levels: null,
      summary:
        i === 0
          ? {
              status: 'ready',
              summary: {
                strengths: [
                  {
                    text: 'Priya wrote the regression suite of payments-qa.',
                    citations: [
                      { itemId: id(20), label: 'payments-qa', quote: 'authored 212 of 240 commits', claim: false },
                    ],
                  },
                ],
                risks: [],
                round1: null,
                recommendation: {
                  action: 'advance',
                  focus: null,
                  citations: [{ itemId: null, label: 'Assessment', quote: 'Work meets the need', claim: false }],
                },
              },
            }
          : { status: 'preparing' },
      facts: null,
      decision: null,
      questions:
        i === 0
          ? {
              status: 'suggested',
              questions: [{ text: 'How did you pick the flaky tests to fix first?', sources: ['payments-qa'] }],
            }
          : { status: 'not_suggested' },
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

const levelRow = (n: number, name: string, proven: number, claimed: number, needed: number) => ({
  competencyId: id(60 + n),
  name,
  proven,
  claimed,
  needed,
});

const NO_BRAND: ClientBrand = { color: null, onColor: null };
const show = (
  value = view(),
  sent = { respondedAt: null as Date | null, responses: [] as never[] },
  decided = false,
  brand = NO_BRAND,
) =>
  render(
    // The layout's strings only, as the browser gets them: a namespace missing there fails here.
    // mutation check: removed 'tableCards' from SHARE_NAMESPACES -> 24 tests failed (MISSING_MESSAGE)
    <IntlProvider
      {...intl}
      messages={shareMessages(intl.messages)}
      onError={(error) => {
        throw error;
      }}
    >
      <ClientShare
        token={TOKEN}
        view={value}
        share={{ sharedAt: new Date('2026-12-05T07:20:00.000Z'), expiresAt: new Date('2026-12-19T07:20:00.000Z') }}
        sent={sent}
        decided={decided}
        brand={brand}
      />
    </IntlProvider>,
  );
const review = (name: string) => userEvent.click(screen.getByRole('button', { name: `Review ${name}` }));
const details = (name: string) => screen.getByRole('region', { name });
const answer = (name: string, choice: string) =>
  within(screen.getByRole('radiogroup', { name: `Your answer for ${name}` })).getByRole('radio', { name: choice });

describe('Feature: The client’s shortlist as an agency-branded report (AIV-P1-551)', () => {
  it('Scenario: The report shows the header, the signed note, the count with its basis, and one row per person', () => {
    show();
    const header = screen.getByRole('banner');
    expect(header.textContent).toContain('Gulf Talent Partners');
    expect(header.textContent).toContain('Private & confidential');
    expect(within(header).getByRole('heading', { level: 1 }).textContent).toBe('QA Automation Engineer · Dubai');
    expect(header.textContent).toContain('Shortlist for Falcon Pay');
    expect(header.textContent).toContain('/ 5 December 2026');
    expect(header.textContent).toContain('Answer by Tue 8 Dec');
    const note = screen.getByRole('figure', { name: 'Recruiter’s assessment' });
    expect(note.textContent).toContain('Hi Huda, here are the 3 strongest of 21 for the QA role.');
    expect(note.textContent).toContain('Layla Haddad · Recruitment partner / Recruiter’s assessment');
    expect(screen.getByRole('heading', { level: 2, name: '3 candidates for review' })).toBeTruthy();
    expect(document.body.textContent).toContain('Observed· At pack creation');
    for (const text of [
      'Solid: backed by evidence',
      'Stripes: potential if claims hold',
      'Unverified claims count zero',
    ])
      expect(document.body.textContent).toContain(text);
    expect(screen.getByRole('img', { name: '82 of 100 backed by evidence · up to 90 if claims hold' })).toBeTruthy();
    // The strongest line rests on inspected work: Priya's cited statement, the others' inspected strength.
    expect(screen.getByText('Priya wrote the regression suite of payments-qa.')).toBeTruthy();
    expect(screen.getAllByText('Automated test suites, inspected')).toHaveLength(2);
    expect(screen.getAllByText('No claim increase')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('@');
  });

  it('Scenario: The scoring guide lists each competency, required or optional, with its weight', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Scoring guide · 2 competencies, 1 required' }));
    const items = screen.getAllByRole('listitem').filter((li) => li.textContent?.endsWith('%'));
    expect(items.map((li) => li.textContent)).toEqual(['Automated test suitesRequired60%', 'Test dataOptional40%']);
  });

  it('Scenario: Review opens one person’s details with cited sources, questions and the feedback; Close folds it', async () => {
    show();
    const button = screen.getByRole('button', { name: 'Review Priya Nair' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await review('Priya Nair');
    expect(screen.getByRole('button', { name: 'Close Priya Nair' }).getAttribute('aria-expanded')).toBe('true');
    const priya = details('Priya Nair');
    expect(priya.textContent).toContain('72% confirmed by a second source · 7 of 11 competencies at your level');
    expect(within(priya).getByText('authored 212 of 240 commits').closest('mark')).toBeTruthy();
    expect(priya.textContent).toContain('Source: payments-qa');
    expect(priya.textContent).toContain('How did you pick the flaky tests to fix first?');
    // AIV-P1-471: the AI summary is Credalent's suggestion, never the agency's word.
    expect(priya.textContent).toContain('Credalent suggests');
    expect(priya.textContent).toContain('Your feedback to Gulf Talent Partners');
    // No pack summary yet: Simple mode's strengths and gap, in words; a CV line is a claim.
    await review('Daniel Novak');
    expect(details('Daniel Novak').textContent).toContain('CI test runs, from the CV');
    expect(details('Daniel Novak').textContent).toContain('API and SQL below what the job needs');
    await userEvent.click(screen.getByRole('button', { name: 'Close Priya Nair' }));
    expect(screen.getByRole('button', { name: 'Review Priya Nair' }).getAttribute('aria-expanded')).toBe('false');
  });

  // SAFETY: mutation check: "Review feedback" called onConfirm, not onSend -> this test failed (sent before the confirm)
  it('Scenario: Feedback is reviewed first and sent only on confirm, each answer with its reason', async () => {
    fake.send.mockResolvedValue({ status: 'sent', respondedAt: new Date('2026-12-06T08:00:00.000Z') });
    show();
    expect(document.body.textContent).toContain('0 of 3 reviewed');
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei']) await review(name);
    await userEvent.click(answer('Priya Nair', 'Interview'));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reason for Priya Nair (optional)' }),
      'Strong suite work',
    );
    await userEvent.click(answer('Daniel Novak', 'Not now'));
    await userEvent.click(answer('Hessa Al Mazrouei', 'Question'));
    expect(document.body.textContent).toContain('2 of 3 reviewed');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your question about Hessa Al Mazrouei' }),
      'Has she led a payments test plan?',
    );
    expect(document.body.textContent).toContain('3 of 3 reviewed');
    await userEvent.click(screen.getByRole('button', { name: 'Review feedback' }));
    expect(fake.send).not.toHaveBeenCalled();
    const confirm = screen.getByRole('region', { name: 'Your feedback to Gulf Talent Partners' });
    expect(
      within(confirm)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Priya Nair: Interview · Strong suite work',
      'Daniel Novak: Not now',
      'Hessa Al Mazrouei: Question · Has she led a payments test plan?',
    ]);
    expect(confirm.textContent).toContain('No candidate is contacted by sending them.');
    // SAFETY: mutation check: answers stayed editable while confirming (readOnly without `confirming`) -> this failed
    expect(answer('Daniel Novak', 'Interview').matches(':disabled')).toBe(true);
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send my choices' }));
    expect(fake.send).toHaveBeenCalledExactlyOnceWith({
      token: TOKEN,
      responses: [
        { candidateId: id(1), choice: 'interview', feedback: 'Strong suite work', willJoin: false, times: [] },
        { candidateId: id(2), choice: 'hold' },
        { candidateId: id(3), choice: 'question', feedback: 'Has she led a payments test plan?' },
      ],
    });
    expect(screen.getByText('Sent. Thank you, Layla Haddad will be in touch.')).toBeTruthy();
    expect(answer('Priya Nair', 'Interview').matches(':disabled')).toBe(true);
  });

  it('Scenario: Change answers returns focus to Review feedback and nothing is sent', async () => {
    show();
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei']) {
      await review(name);
      await userEvent.click(answer(name, 'Interview'));
    }
    const send = screen.getByRole('button', { name: 'Review feedback' });
    await userEvent.click(send);
    expect(document.activeElement?.textContent).toBe('Your feedback to Gulf Talent Partners');
    await userEvent.click(screen.getByRole('button', { name: 'Change answers' }));
    expect(document.activeElement).toBe(send);
    expect(fake.send).not.toHaveBeenCalled();
  });

  it('Scenario Outline: an unanswered person or a Question with no text is opened and named, and nothing is sent', async () => {
    show();
    await review('Priya Nair');
    await userEvent.click(answer('Priya Nair', 'Question'));
    await userEvent.click(screen.getByRole('button', { name: 'Review feedback' }));
    expect(screen.getByRole('alert').textContent).toContain('0 of 3 reviewed');
    // The rows the send found unanswered open by themselves.
    expect(screen.getByRole('button', { name: 'Close Daniel Novak' }).getAttribute('aria-expanded')).toBe('true');
    expect(fake.send).not.toHaveBeenCalled();
  });

  it.each([
    ['gone', 'This link is no longer active. Ask your recruiter for a new one.'],
    ['decided', 'The decisions on this shortlist are already recorded. Nothing was sent.'],
    ['limited', 'Too many tries from this link.'],
  ])('Scenario Outline: a send answered %s says so', async (status, text) => {
    fake.send.mockResolvedValue({ status });
    show();
    for (const name of ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei']) {
      await review(name);
      await userEvent.click(answer(name, 'Interview'));
    }
    await userEvent.click(screen.getByRole('button', { name: 'Review feedback' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send my choices' }));
    expect(screen.getByRole('alert').textContent).toContain(text);
  });

  it('Scenario Outline: an already answered link shows the answers read-only', async () => {
    show(view(), {
      respondedAt: new Date('2026-12-06T08:00:00.000Z'),
      responses: [
        { candidateId: id(1), choice: 'interview', feedback: null },
        { candidateId: id(2), choice: 'hold', feedback: null },
        { candidateId: id(3), choice: 'question', feedback: 'Has she led a payments test plan?' },
      ] as never[],
    });
    await review('Daniel Novak');
    expect(answer('Daniel Novak', 'Not now')).toHaveProperty('checked', true);
    expect(answer('Daniel Novak', 'Not now').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Review feedback' })).toBeNull();
  });

  // SAFETY: mutation check: `answering` ignored the `decided` prop -> this test failed (the feedback form was drawn)
  it('a decided pack (AIV-P1-218): the recipient reviews, with no answer form and nothing to send', async () => {
    show(view(), { respondedAt: null, responses: [] }, true);
    await review('Priya Nair');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Review feedback' })).toBeNull();
    expect(document.body.textContent).toContain('Candidates are not contacted from this page.');
  });

  it('a decided view shows each recorded decision as a person’s, with who and when', async () => {
    const decided = view();
    show(
      {
        ...decided,
        decided: { by: 'Layla Haddad', at: new Date('2026-12-07T08:00:00.000Z') },
        // A round number reads the `interviews` strings, which the share layout must send (AIV-P2-033).
        // SAFETY: mutation check: removed 'interviews' from SHARE_NAMESPACES -> this test failed
        nextRound: { n: 2, name: null },
        members: decided.members.map((m, i) => ({ ...m, decision: i === 0 ? 'advance' : 'hold' })),
      } as ClientView,
      undefined,
      true,
    );
    await review('Priya Nair');
    expect(details('Priya Nair').textContent).toContain('Recorded by Layla Haddad on 7 December 2026');
    expect(details('Priya Nair').textContent).toContain('Decision: Advance to Round 2');
  });

  it('the snapshot is labelled "At pack creation" and no later score is mentioned', () => {
    show();
    expect(screen.getByText('Score backed by evidence · at pack creation')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bnow\b.*of 100|when added/);
  });

  it('nothing internal: no link, no recruiter control, no "Preview" badge; "Powered by Credalent" always closes it', () => {
    show();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    for (const text of ['Back to the pack', 'Preview', 'Edit', 'Record decisions', 'Share pack'])
      expect(screen.queryByRole('button', { name: text })).toBeNull();
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toContain('Gulf Talent Partners· Prepared for Falcon Pay');
    expect(footer.textContent).toContain('Powered by Credalent. People decide, nobody is rejected automatically.');
  });

  // AIV-P1-291 Scenario: The share page shows the logo; with none stored, the letter placeholder.
  it.each([false, true])('the header shows the logo stored with the link, served through it (decided: %s)', (done) => {
    show({ ...view(), logoFileId: '0190d4a2-0000-7000-8000-000000001291' }, undefined, done);
    const logo = screen.getByRole('img', { name: 'Gulf Talent Partners logo' });
    expect(logo.tagName).toBe('IMG');
    expect(logo.getAttribute('src')).toBe(`/share/${TOKEN}/logo`);
  });

  it('with no logo and no brand colour, the header is the accent band with the initials', () => {
    show();
    const tile = screen.getByRole('img', { name: 'Gulf Talent Partners logo' });
    expect(tile.textContent).toBe('GT');
    expect(screen.getByRole('banner').parentElement?.className).toContain('bg-accent-ink');
  });

  // SAFETY: mutation check: BrandStrip drawn without `brand` -> this test failed (the accent band, not the agency colour)
  it.each(['#FFDA33', '#7A2A5E'])('the header is the agency’s own colour %s with its readable text', (color) => {
    const brand = clientBrand(color);
    show(view(), undefined, false, brand);
    const band = screen.getByRole('banner').parentElement as HTMLElement;
    expect(band.className).toContain('bg-agency');
    expect(band.className).toContain('text-on-agency');
    const scope = band.parentElement as HTMLElement;
    expect(scope.style.getPropertyValue('--agency')).toBe(color);
    expect(scope.style.getPropertyValue('--on-agency')).toBe(brandForeground(color));
    expect(contrastRatio(color, brandForeground(color))).toBeGreaterThanOrEqual(4.5);
    // The initials sit on the band in its own colours; the buttons stay Credalent Blue, never the brand.
    expect(screen.getByRole('img', { name: 'Gulf Talent Partners logo' }).className).toContain('bg-on-agency');
    for (const button of screen.getAllByRole('button')) expect(button.className).not.toContain('--agency');
  });

  it('A link shared before answer-by dates shows no "Answer by" and every other section', () => {
    show(view(null));
    expect(document.body.textContent).not.toContain('Answer by');
    expect(screen.getByText('3 people on this shortlist')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What the numbers mean' })).toBeTruthy();
  });
});

/** Each row's name, in page order, from its Review button. */
const names = () =>
  screen.getAllByRole('button', { name: /^Review (?!feedback)/ }).map((b) => b.getAttribute('aria-label'));

// AIV-P1-471: the client view says only what is true.
describe('Feature: The client view says only what is true', () => {
  // SAFETY: mutation check: drew the "Recommended" chip on every row -> this test failed
  it('Scenario: Nobody is "Recommended" unless the recruiter says so', () => {
    show();
    expect(document.body.textContent).not.toContain('Recommended');
  });

  it('Scenario: "Recommended" follows the recruiter\'s choice, listed first', () => {
    show({ ...view(), recommended: [id(2)] } as ClientView);
    expect(names()).toEqual(['Review Daniel Novak', 'Review Priya Nair', 'Review Hessa Al Mazrouei']);
    expect(screen.getAllByText('Recommended')).toHaveLength(1);
  });

  it('Scenario: A competency backed only by a scorecard is not called inspected', async () => {
    const interviewed = MEMBERS.map((m, i) =>
      i === 1
        ? { ...m, strengths: [{ name: 'Set product strategy', source: 'interview' as const }], interview: true }
        : m,
    );
    show(view({ members: interviewed }));
    expect(screen.getByText('Set product strategy, shown in interview')).toBeTruthy();
    await review('Daniel Novak');
    expect(details('Daniel Novak').textContent).not.toContain('inspected');
    expect(document.body.textContent).toContain('counting work we could inspect and what interviewers saw');
  });

  it('Scenario: The headline does not judge people who were not assessed', () => {
    show(view({ members: MEMBERS.slice(0, 1), applicants: 4, notAssessed: 3 }));
    expect(screen.getByText('1 person on this shortlist, from 4 applicants · 3 not assessed yet')).toBeTruthy();
    expect(document.body.textContent).not.toContain('worth interviewing');
  });
});

const after = (withSimple = true) => {
  const value = view(withSimple ? {} : null);
  const [priya, ...rest] = value.members;
  if (!priya) throw new Error('No member');
  return {
    ...value,
    members: [
      {
        ...priya,
        interviewed: true,
        countsInterviews: true,
        verified: 0,
        findings: [
          // What a finding never carries reaches nothing drawn, whatever the stored view holds.
          { competency: 'Retrieval pipelines', rating: 'not_shown', round: 2, roundName: null, note: 'Raw note' },
          { competency: 'Test data', rating: 'clearly_shown', round: 2, roundName: 'Panel' },
        ],
      },
      ...rest,
    ],
  } as unknown as ClientView;
};

// AIV-P1-785 (F131, F132, F133, F134): Priya had two rounds; Daniel none.
describe('Scenario: The client sees the interviewer’s finding', () => {
  it('says what was asked and not shown, and names the interview as the source of what only it showed', async () => {
    show(after());
    await review('Priya Nair');
    const found = within(details('Priya Nair')).getByRole('list', { name: 'What the interviews found' });
    expect(
      within(found)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Retrieval pipelines: asked in Round 2, not shown. Source: Round 2 interview',
      'Test data: clearly shown in Panel. Source: Panel interview',
    ]);
    expect(within(details('Priya Nair')).getByText('Shown in their work or in an interview')).toBeTruthy();
    expect(screen.getByText(/counting work we could inspect and what interviewers saw/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Raw note');
    expect(document.body.textContent).not.toContain('Backed by their work');
  });

  // AIV-P1-801: the levels' words were not among the page's own strings, so "Review" ended in the 500 page.
  // SAFETY: mutation check: removed 'proficiency' from SHARE_NAMESPACES -> this test failed (MISSING_MESSAGE)
  it('a person with no written summary opens on the competencies met and short, in every state', async () => {
    const value = view();
    const [first] = value.members;
    if (!first) throw new Error('no member');
    first.summary = {
      status: 'unavailable',
      strengths: [
        { ...levelRow(1, 'Automated test suites', 4, 4, 3), interview: 'Round 1 interview' },
        levelRow(2, 'CI', 3, 3, 3),
      ],
      risks: [
        levelRow(3, 'Test data', 1, 4, 3),
        levelRow(4, 'API and SQL', 1, 2, 4),
        levelRow(5, 'Mentoring', 0, 0, 2),
      ],
    };
    show(value);
    await review('Priya Nair');
    for (const name of ['Automated test suites', 'CI', 'Test data', 'API and SQL', 'Mentoring'])
      expect(details('Priya Nair').textContent).toContain(name);
    expect(details('Priya Nair').textContent).not.toContain('being prepared');
  });

  it('a source with nothing to quote is its label alone, and a score from before the interview says inspected work', async () => {
    const value = after();
    const [priya] = value.members;
    if (priya?.summary?.status !== 'ready') throw new Error('No summary');
    priya.summary.summary.round1 = {
      text: 'She defended the design.',
      citations: [{ itemId: id(21), label: 'Interviewer’s scorecard, 26 Nov', quote: '', claim: false }],
    };
    priya.countsInterviews = false;
    show(value);
    await review('Priya Nair');
    const finding = within(details('Priya Nair')).getByText('She defended the design.').closest('div');
    expect(finding?.querySelector('mark')).toBeNull();
    expect(within(details('Priya Nair')).getByText(/Interviewer’s scorecard, 26 Nov/)).toBeTruthy();
    expect(within(details('Priya Nair')).getByText('Backed by their work')).toBeTruthy();
    expect(screen.getByText(/counting only work we could inspect/)).toBeTruthy();
  });

  it('offers "Move forward" to who was interviewed, with no interview to join, and "Interview" to who was not', async () => {
    show(after());
    await review('Priya Nair');
    await userEvent.click(answer('Priya Nair', 'Move forward'));
    expect(within(details('Priya Nair')).queryByText(/join the interview/)).toBeNull();
    expect(within(details('Priya Nair')).queryByText(/ask in the interview/)).toBeNull();
    await review('Daniel Novak');
    expect(answer('Daniel Novak', 'Interview')).toBeTruthy();
  });

  it('a person stored with no summary and no questions is drawn without them', async () => {
    const value = view();
    const { summary: _summary, questions: _questions, ...bare } = value.members[0] ?? {};
    const stored = { ...value, members: [bare, ...value.members.slice(1)] };
    show(clientViewFrom(JSON.parse(JSON.stringify(stored)) as Record<string, unknown>, new Set()));
    await review('Priya Nair');
    expect(within(details('Priya Nair')).getByText('No questions suggested yet.')).toBeTruthy();
    expect(within(details('Priya Nair')).queryByText('Credalent suggests')).toBeNull();
  });

  it('a link sent from the pack page reads the recruiter’s own second-source words, 0% included', async () => {
    show(after(false));
    await review('Priya Nair');
    expect(within(details('Priya Nair')).getByText(/^0% confirmed by a second source/)).toBeTruthy();
  });
});

describe('the link once the plan has no client page (AIV-P5-043)', () => {
  // With the public page's own strings only: a key outside them would not show.
  it('says to ask the recruiter and nothing about a candidate', () => {
    render(
      <IntlProvider {...intl} messages={shareMessages(intl.messages)}>
        <ClientLinkLocked />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'This page is not available' })).toBeTruthy();
    expect(screen.getByText('Ask your recruiter.')).toBeTruthy();
  });
});
