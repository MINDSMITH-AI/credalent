// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScorecardState } from '@/features/scorecard/components/ScorecardState.tsx';
import { startingDraft, type ScorecardCompetency, type ScorecardData } from '@/features/scorecard/domain/scorecard.ts';
import { AskAssistantProvider } from '@/features/assistant';
import { encodeOrigin, resolveOrigin } from '@/features/interviews/domain/origin.ts';
import { ScorecardClient } from './ScorecardClient.tsx';

// AIV-P2-004: the scorecard form with its controller, the server action and the router faked. Daniel Novak’s Round 1
// on Senior AI Engineer, as the Interview artboard draws it (synthetic cast, personas.md).
const fake = vi.hoisted(() => ({
  save: vi.fn(),
  start: vi.fn(),
  push: vi.fn(),
  preview: vi.fn(),
  submit: vi.fn(),
  refresh: vi.fn(),
  fill: vi.fn(),
  plan: vi.fn(),
  suggest: vi.fn(),
}));
vi.mock('@/features/evidence-profile/services/suggestQuestions.ts', () => ({ suggestQuestions: fake.suggest }));
vi.mock('@/features/interviews/services/planNextRound.ts', () => ({ planNextRound: fake.plan }));
vi.mock('@/features/scorecard/services/saveDraft.ts', () => ({ saveScorecardDraft: fake.save }));
vi.mock('@/features/scorecard/services/submitScorecard.ts', () => ({ submitScorecard: fake.submit }));
vi.mock('@/features/scorecard/services/previewEffect.ts', () => ({ previewScorecardRatings: fake.preview }));
vi.mock('@/features/interviews/services/startInterview.ts', () => ({ startInterview: fake.start }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: fake.push, refresh: fake.refresh }) }));
vi.mock('@/features/interview-summary/services/summaryActions.ts', () => ({ fillScorecard: fake.fill }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  // A wide screen: jsdom's own is 1024 px, where the competency list gives way to the narrow steps.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  fake.save.mockResolvedValue(true);
  fake.preview.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const RETRIEVAL = '0190d4a2-0000-7000-9000-000000000040';
const COST = '0190d4a2-0000-7000-9000-000000000041';
const NOTE = 'Walked through the 200-question set he built';
const BLOCKED =
  'Rate at least one competency before submitting, or mark its questions Not asked or Not answered. Leave the rest unrated: they stay gaps.';
const question = (text: string) => ({ text, strongAnswer: 'Names the set.', weakAnswer: 'No detail.', citations: [] });

const competencies: ScorecardCompetency[] = [
  {
    competencyId: RETRIEVAL,
    name: 'Retrieval and evaluation',
    weightPercent: 20,
    other: false,
    evidence: {
      competencyId: RETRIEVAL,
      name: 'Retrieval and evaluation',
      weightPercent: 20,
      lead: { strength: 'supporting', provenance: 'claim' },
      items: [{ id: 'e-cv', excerpt: 'raised answer accuracy from 71% to 88%', highlighted: false, own: null }],
      sources: [{ key: 's-cv', kind: 'text', text: 'CV, page 1' }],
      claimOnly: true,
      limits: [],
      claims: true,
    },
    description: null,
    liveTask: null,
    questions: [
      question('How was the 71% measured, on which questions, and who built that set?'),
      question('What did you change between 71% and 88%, and what did you try that did not work?'),
    ],
  },
  {
    competencyId: COST,
    name: 'Cost and reliability',
    weightPercent: 15,
    other: false,
    evidence: {
      competencyId: COST,
      name: 'Cost and reliability',
      weightPercent: 15,
      lead: { strength: 'medium', provenance: 'submitted' },
      items: [
        {
          id: 'e-doc',
          excerpt: 'rolled back the index change',
          source: 'Incident review, March',
          highlighted: true,
          own: null,
        },
      ],
      sources: [{ key: 's-doc', kind: 'text', text: 'Incident review, March (PDF)' }],
      claimOnly: false,
      limits: ['It shows the fix, but not his part in the on-call response.'],
      claims: false,
    },
    description: null,
    liveTask: null,
    questions: [
      question('In the March incident, what did you do in the first thirty minutes?'),
      question('What would you watch to catch it earlier next time?'),
    ],
  },
];

const data = (over: Partial<ScorecardData> = {}): ScorecardData => ({
  jobId: '33333333-3333-4333-8333-333333333333',
  candidateId: '44444444-4444-4444-8444-444444444444',
  interviewId: '0190d4a2-0000-7000-9000-000000000060',
  interviewerUserId: '0190d4a2-0000-7000-9000-0000000000a1',
  candidate: 'Daniel Novak',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  plan: [null, null, null],
  scheduledAt: '2026-11-18T10:00:00.000Z',
  started: false,
  today: true,
  interviewer: null,
  profileHref: '/app/candidates/p-daniel?job=j-ai',
  rankingHref: '/app/jobs/j-ai/candidates',
  video: true,
  meetingUrl: null,
  meetingTool: null,
  submitted: false,
  assessed: { at: '2026-11-12T08:00:00.000Z', backedScore: 55, upperBound: 70 },
  competencies,
  guide: null,
  canEdit: true,
  // Chosen, so a submit asks nothing about it; the scenario without one says so.
  draft: { ...startingDraft(competencies, null), recommendation: 'more_evidence' },
  ...over,
});

const show = (over: Partial<ScorecardData> = {}) =>
  render(
    <IntlProvider {...intl}>
      <ScorecardClient data={data(over)} />
    </IntlProvider>,
  );

// A panel that is not shown is out of the accessibility tree: a test opens the tab it reads, as a person does.
const openTab = (name: string) => {
  const tab = screen.getByRole('radio', { name: new RegExp(`^${name}`) }) as HTMLInputElement;
  if (!tab.checked) fireEvent.click(tab);
};
const review = () => openTab('Review and submit');
const notes = () => openTab('Meeting notes');
// Only the current competency is drawn (AIV-P1-714): opening one is a click on its row of the list.
const card = (name: string) => {
  openTab('Interview guide');
  if (!screen.queryByRole('region', { name: new RegExp(`^${name}`) }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
  return screen.getByRole('region', { name: new RegExp(`^${name}`) });
};
const rating = (name: string) => within(card(name)).getByRole('radiogroup', { name: `Your assessment: ${name}` });

describe('The assistant strip (AIV-P1-514)', () => {
  it("shows inside the shell's AskAssistantProvider and draws nothing without it", () => {
    const { unmount } = show();
    expect(screen.queryByText('Ask Credalent, or let your agent do it')).toBeNull();
    unmount();
    render(
      <IntlProvider {...intl}>
        <AskAssistantProvider value={() => {}}>
          <ScorecardClient data={data()} />
        </AskAssistantProvider>
      </IntlProvider>,
    );
    expect(screen.getByText('Ask Credalent, or let your agent do it')).toBeTruthy();
    expect(screen.getByText('Show a job’s interviews and decision pack')).toBeTruthy();
  });
});

describe('Scenario: Scorecard shows what to test', () => {
  it('draws the header, the rounds and each competency with its evidence, source, questions, rating and note', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Daniel Novak' })).toBeTruthy();
    // AIV-P1-165 §12: plain words; no "structured screen", "evidence defence" or "panel" anywhere on the page.
    expect(document.body.textContent).toContain(
      'Senior AI Engineer · Today, 14:00 Gulf time · Interviewer: You · Status: Open',
    );
    expect(screen.getByRole('link', { name: 'Senior AI Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/33333333-3333-4333-8333-333333333333/candidates',
    );
    expect(document.body.textContent).not.toMatch(/structured screen|evidence defence|panel/i);
    expect(
      within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard').getAttribute('placeholder'),
    ).toBe('What the candidate said or did');
    expect(
      within(screen.getByRole('list', { name: 'Interview rounds' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Evidence assessedThu 12 NovObserved',
      'Round 1Current round',
      'Round 2If shortlisted',
      'Round 3If shortlisted',
    ]);

    const retrieval = card('Retrieval and evaluation');
    expect(within(retrieval).getByRole('heading', { level: 2 }).textContent).toBe(
      'Retrieval and evaluation · weight 20%',
    );
    // AIV-P1-165 §10/§11: a CV claim shows its stored strength, as on the profile and in Compare, is named a claim in
    // neutral ink, and states its limit once.
    expect(within(retrieval).getByText('Supporting')).toBeTruthy();
    expect(within(retrieval).getByText('Claim, not yet shown in work')).toBeTruthy();
    // SAFETY: a claim’s words are shown plain, never highlighted (AGENTS.md 1.6).
    expect(within(retrieval).getByText('raised answer accuracy from 71% to 88%').closest('mark')).toBeNull();
    expect(
      within(retrieval)
        .getAllByText(/^Limit:/)
        .map((el) => el.parentElement?.textContent),
    ).toEqual(['Limit: A claim, not inspected work. It counts zero in the score.']);

    const cost = card('Cost and reliability');
    expect(within(cost).getByRole('heading', { level: 2 }).textContent).toBe('Cost and reliability · weight 15%');
    expect(within(cost).getByText('Medium')).toBeTruthy();
    expect(within(cost).getByText('Sent by the candidate')).toBeTruthy();
    expect(within(cost).getByText('Incident review, March (PDF)')).toBeTruthy();
    expect(within(cost).getByText('rolled back the index change').closest('mark')).not.toBeNull();

    for (const name of ['Retrieval and evaluation', 'Cost and reliability']) {
      expect(
        within(rating(name))
          .getAllByRole('radio')
          .map((r) => r.parentElement?.textContent),
      ).toEqual(['Not shown', 'Partly shown', 'Clearly shown', 'Strongly shown']);
      expect(within(card(name)).getByLabelText('What you saw or heard')).toBeTruthy();
      for (const number of [1, 2]) {
        const marks = within(card(name)).getByRole('radiogroup', { name: `Question ${number}` });
        expect(
          within(marks)
            .getAllByRole('radio')
            .map((r) => [r.parentElement?.textContent, (r as HTMLInputElement).checked]),
        ).toEqual([
          ['Asked and answered', false],
          ['Not asked', false],
          ['Not answered', false],
        ]);
      }
    }
  });
});

describe('Code questions beside a ready guide (AIV-P1-191)', () => {
  it('keeps the guide’s questions and marks, and lists the code question apart, with its lines and no mark', () => {
    const [retrieval, cost] = competencies;
    if (!retrieval || !cost) throw new Error('fixture');
    const href = 'https://github.com/daniel-demo/assistant/blob/a1b2c3d/tests/test_recall.py#L41-L41';
    const why = {
      ...question('Why does the recall test sleep first?'),
      code: [{ key: 'code:0', file: 'test_recall.py', startLine: 41, endLine: 41, href }],
    };
    show({
      guide: { status: 'ready', gaps: 2 },
      competencies: [{ ...retrieval, codeQuestions: [why] }, cost],
    });
    const first = within(card('Retrieval and evaluation'));
    const list = within(first.getByRole('list', { name: 'About the candidate’s own code' }));
    expect(list.getByText('Why does the recall test sleep first?')).toBeTruthy();
    expect(list.getByRole('link', { name: /test_recall\.py, line 41/ }).getAttribute('href')).toBe(href);
    expect(list.queryByRole('radio')).toBeNull();
    expect(first.getByText('How was the 71% measured, on which questions, and who built that set?')).toBeTruthy();
    expect(within(card('Cost and reliability')).queryByRole('list', { name: /own code/ })).toBeNull();
  });
});

describe('Scenario: No AI or overall judgement of the person', () => {
  it('Scenario: the guide shows its gaps line, what the candidate is told, the live task and its AI-use policy (AIV-P2-003)', () => {
    const [retrieval, cost] = competencies;
    if (!retrieval || !cost) throw new Error('fixture');
    show({
      guide: { status: 'ready', gaps: 2 },
      competencies: [
        {
          ...retrieval,
          description: 'In this part you will walk us through how you measured answer quality.',
          liveTask: {
            scenario: 'Design how you would grade 200 made-up answers.',
            minutes: 15,
            aiPolicy: 'allowed_with_disclosure',
            quotes: ['raised answer accuracy from 71% to 88%'],
          },
        },
        cost,
      ],
    });
    expect(screen.getByText('Round 1 guide generated with questions for 2 competencies.')).toBeTruthy();
    const first = within(card('Retrieval and evaluation'));
    expect(first.getByText('In this part you will walk us through how you measured answer quality.')).toBeTruthy();
    expect(first.getByText('Design how you would grade 200 made-up answers.')).toBeTruthy();
    expect(
      first.getByText(/Suggested time: 15 minutes · AI use: allowed\. Tell us what you used it for\./),
    ).toBeTruthy();
    expect(within(card('Cost and reliability')).getByText('No live task for this competency')).toBeTruthy();
  });

  it.each([
    ['no_gaps', 'No open gaps. Use the structured questions for this round.'],
    ['failed', 'Guide could not be generated. Write your own questions on each competency.'],
  ] as const)('a %s guide says so', (status, text) => {
    show({ guide: { status, gaps: 0 } });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText('No live task for this competency')).toBeNull();
  });

  it('shows no overall score, interview summary, communication, English, confidence, attitude or soft-skill score', () => {
    const { container } = show();
    expect(container.textContent).not.toMatch(/overall|summary|communication|english|confidence|attitude|soft.skill/i);
    // The only radio groups are the tabs, the one competency's rating, the recommendation and each question's mark.
    expect(
      screen
        .getAllByRole('radiogroup')
        .filter((g) => !/^Question \d/.test(g.textContent ?? '') && !g.textContent?.startsWith('Scorecard sections')),
    ).toHaveLength(1);
  });
});

describe('Scenario: Rate and note', () => {
  it('the keyboard rates, the note is typed, and "Save and close" saves the draft and opens Interviews', async () => {
    const user = userEvent.setup();
    show();
    const radios = within(rating('Retrieval and evaluation')).getAllByRole('radio');
    radios[0]?.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect((radios[2] as HTMLInputElement).checked).toBe(true);
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    await user.click(screen.getByRole('button', { name: 'Save and close' }));

    const sent = fake.save.mock.calls.at(-1)?.[0];
    expect(sent.interviewId).toBe(data().interviewId);
    expect(sent.draft.competencies[0]).toMatchObject({ rating: 'clearly_shown', note: NOTE });
    expect(sent.draft.competencies[1]).toMatchObject({ rating: null, note: '' });
    expect(fake.push).toHaveBeenCalledWith('/app/interviews');
    // The assessment line is as it was: saving a draft changes no score.
    expect(screen.getByText('Thu 12 Nov')).toBeTruthy();
  });

  it('a draft that could not be saved says so and stays on the page', async () => {
    fake.save.mockResolvedValue(false);
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    expect(screen.getByText('We could not save your draft. Try again.')).toBeTruthy();
    expect(fake.push).not.toHaveBeenCalled();
  });

  it('saves by itself a moment after a change', async () => {
    vi.useFakeTimers();
    show();
    const cost = within(rating('Cost and reliability')).getAllByRole('radio')[1];
    act(() => cost?.click());
    expect(fake.save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(fake.save.mock.calls[0]?.[0].draft.competencies[1].rating).toBe('partly_shown');
    expect(screen.getByText(/^Draft saved\./)).toBeTruthy();
  });

  it('leaving the page before that moment still saves what was changed', async () => {
    const user = userEvent.setup();
    const { unmount } = show();
    await user.click(within(rating('Cost and reliability')).getAllByRole('radio')[3] as HTMLElement);
    expect(fake.save).not.toHaveBeenCalled();
    unmount();
    expect(fake.save.mock.calls[0]?.[0].draft.competencies[1].rating).toBe('strongly_shown');
  });
});

// Whether closing the tab now would ask first.
const closing = () => {
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  return unload.defaultPrevented;
};
/** A link to another page of the app, as the sidebar's. */
const link = () => {
  const away = document.createElement('a');
  away.href = '/app/jobs';
  document.body.append(away);
  fireEvent.click(away);
  away.remove();
};
const rateCost = () => fireEvent.click(within(rating('Cost and reliability')).getAllByRole('radio')[1] as HTMLElement);

describe('Scenario: Typed text is not lost (AIV-P1-784)', () => {
  // SAFETY: mutation check: removed setDirty(true) from change -> both tests failed (no prompt, no save before leaving)
  it('closing the tab right after a change asks first, and no longer once it is saved', async () => {
    vi.useFakeTimers();
    show();
    expect(closing()).toBe(false);
    rateCost();
    expect(closing()).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(closing()).toBe(false);
  });

  it('a link saves first; when that fails it stays and says so, and a second press leaves', async () => {
    vi.useFakeTimers();
    show();
    rateCost();
    fake.save.mockResolvedValue(false);
    await act(async () => link());
    expect(fake.push).not.toHaveBeenCalled();
    expect(screen.getByText('We could not save your draft. Try again.')).toBeTruthy();
    await act(async () => link());
    expect(fake.push).toHaveBeenCalledWith('/app/jobs');
    cleanup();
    fake.push.mockClear();
    fake.save.mockReset().mockResolvedValue(true);
    show();
    rateCost();
    await act(async () => link());
    expect(fake.save).toHaveBeenCalledOnce();
    expect(fake.push).toHaveBeenCalledWith('/app/jobs');
  });
});

// SAFETY: mutation check: any failed save let the next link leave at once -> this test failed (one save, the note lost)
it('a link pressed after a failed autosave tries the save again before it leaves (AIV-P1-784)', async () => {
  vi.useFakeTimers();
  fake.save.mockResolvedValue(false);
  show();
  rateCost();
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(fake.save).toHaveBeenCalledOnce();
  fake.save.mockResolvedValue(true);
  await act(async () => link());
  expect(fake.save).toHaveBeenCalledTimes(2);
  expect(fake.push).toHaveBeenCalledWith('/app/jobs');
});

describe('Scenario Outline: A competency that was not tested stays a gap', () => {
  it.each(['Not asked', 'Not answered'])('every question marked "%s" disables the rating', async (mark) => {
    const user = userEvent.setup();
    show();
    const cost = card('Cost and reliability');
    await user.click(within(rating('Cost and reliability')).getAllByRole('radio')[0] as HTMLElement);
    const [first, second] = within(cost).getAllByRole('radio', { name: mark });
    await user.click(first as HTMLElement);
    // One question still open: the rating is still there to give.
    expect((rating('Cost and reliability') as HTMLFieldSetElement).disabled).toBe(false);
    expect(within(cost).queryByText('Not assessed in this round · stays a gap')).toBeNull();
    await user.click(second as HTMLElement);
    expect((rating('Cost and reliability') as HTMLFieldSetElement).disabled).toBe(true);
    expect(within(cost).getByText('Not assessed in this round · stays a gap')).toBeTruthy();
    // The "Not shown" given before is no longer shown as its rating.
    expect(
      within(rating('Cost and reliability'))
        .getAllByRole('radio')
        .some((r) => (r as HTMLInputElement).checked),
    ).toBe(false);
    // The other competency is untouched.
    expect((rating('Retrieval and evaluation') as HTMLFieldSetElement).disabled).toBe(false);
  });

  // The marks are one radio group (AIV-P1-694): a question has one mark at a time; "Clear mark" takes it back to none.
  it('the marks exclude each other, and Clear mark takes the question back to no mark', async () => {
    const user = userEvent.setup();
    show();
    const marks = within(card('Cost and reliability')).getByRole('radiogroup', { name: 'Question 1' });
    const pressed = () =>
      within(marks)
        .getAllByRole('radio')
        .map((r) => (r as HTMLInputElement).checked);
    await user.click(within(marks).getByRole('radio', { name: 'Not asked' }));
    expect(pressed()).toEqual([false, true, false]);
    await user.click(within(marks).getByRole('radio', { name: 'Not answered' }));
    expect(pressed()).toEqual([false, false, true]);
    await user.click(within(marks).getByRole('radio', { name: 'Asked and answered' }));
    expect(pressed()).toEqual([true, false, false]);
    await user.click(within(card('Cost and reliability')).getByRole('button', { name: 'Clear mark: Question 1' }));
    expect(pressed()).toEqual([false, false, false]);
    expect(within(card('Cost and reliability')).queryByRole('button', { name: 'Clear mark: Question 1' })).toBeNull();
  });

  it('a competency with no suggested question can still be marked as not tested', async () => {
    const [retrieval, cost] = competencies;
    const bare = [retrieval, { ...cost, questions: [] }] as ScorecardCompetency[];
    const user = userEvent.setup();
    show({ competencies: bare, draft: startingDraft(bare, null) });
    const card2 = card('Cost and reliability');
    expect(within(card2).getByText(/^No questions are suggested for this competency yet\./)).toBeTruthy();
    expect(
      within(card2).getByRole('link', { name: 'Suggest questions on the candidate profile' }).getAttribute('href'),
    ).toBe('/app/candidates/p-daniel?job=j-ai');
    const own = within(card2).getByRole('radiogroup', { name: 'Your own questions on this competency' });
    await user.click(within(own).getByRole('radio', { name: 'Not asked' }));
    expect(within(card2).getByText('Not assessed in this round · stays a gap')).toBeTruthy();
  });
});

// AIV-P1-473 "Every competency can be rated": the round's own first, then the rest of the scoring guide, collapsed.
describe('Scenario: Every competency can be rated', () => {
  const python: ScorecardCompetency = {
    competencyId: '0190d4a2-0000-7000-9000-000000000042',
    name: 'Python service engineering',
    weightPercent: 15,
    other: true,
    evidence: null,
    description: null,
    liveTask: null,
    questions: [],
  };
  const all = [...competencies, python];

  // SAFETY: mutation check: unratedCount counted "Other competencies in this job" -> this test failed ("2 of 3 … not rated")
  it('lists the others under "Other competencies in this job" with the same scale, and never asks to rate them', async () => {
    fake.submit.mockResolvedValue('updated');
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    show({ competencies: all, draft: { ...startingDraft(all, null), recommendation: 'shortlist' } });
    // Listed under their own heading, and drawn only once chosen.
    expect(screen.getByRole('heading', { level: 3, name: 'Other competencies in this job' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Your assessment: Python service engineering' })).toBeNull();
    for (const label of ['Not shown', 'Partly shown', 'Clearly shown', 'Strongly shown'])
      expect(within(rating('Python service engineering')).getByRole('radio', { name: label })).toBeTruthy();
    // The round's own two are rated; the other one, left unrated, changes nothing and is never asked about.
    for (const name of ['Retrieval and evaluation', 'Cost and reliability']) {
      await user.click(within(rating(name)).getByRole('radio', { name: 'Clearly shown' }));
      await user.type(within(card(name)).getByLabelText('What you saw or heard'), NOTE);
    }
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.queryByText(/is not rated|are not rated/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(UPDATED)).toBeTruthy();
    const saved = fake.save.mock.calls.at(-1)?.[0] as { draft: ScorecardData['draft'] };
    expect(saved.draft.competencies.map((c) => c.rating)).toEqual(['clearly_shown', 'clearly_shown', null]);
  });
});

describe('Scenario: Rate only what was tested (AIV-P1-165 §12)', () => {
  it('with nothing rated or marked the submit says to rate at least one competency, and sends nothing', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.queryByText(BLOCKED)).toBeNull();
    review();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.getByRole('alert').textContent).toBe(BLOCKED);
    expect(fake.submit).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: `nothingAssessed` blocked on any unrated competency, as before -> this test failed (not submitted)
  it('submits with one competency rated and the other left unrated', async () => {
    fake.submit.mockResolvedValue('updated');
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    // "Submit scorecard" waits for the preview of the ratings (AIV-P2-006).
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    // AIV-P1-172 "A scorecard with unrated competencies asks first": nothing is submitted until "Submit anyway".
    // SAFETY: mutation check: dropped the unrated check from submit -> this test failed (submitted without asking)
    expect(screen.getByRole('alert').textContent).toBe(
      '1 of 2 competencies is not rated. Submit anyway?Rate themSubmit anyway',
    );
    expect(fake.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Rate them' }));
    expect(screen.queryByText(/is not rated|are not rated/)).toBeNull();
    expect(fake.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Submit anyway' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(UPDATED)).toBeTruthy();
    expect(screen.queryByText(BLOCKED)).toBeNull();
    expect(fake.submit).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      previewId: 'p-medium',
      interviewerUserId: data().interviewerUserId,
    });
    // Cost and reliability was never rated: it is saved with no rating, so nothing scores it down.
    const saved = fake.save.mock.calls.at(-1)?.[0] as { draft: ScorecardData['draft'] };
    expect(saved.draft.competencies.map((c) => c.rating)).toEqual(['clearly_shown', null]);
  });

  // AIV-P1-487: a scorecard for an interview that has not happened yet is sent only after "Submit now".
  // SAFETY: mutation check: dropped the early check from submit -> this test failed (it went straight to the preview)
  it('Scenario: submitting before the interview asks first, and "Not yet" sends nothing', async () => {
    fake.submit.mockResolvedValue('updated');
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    show({ scheduledAt: '2099-12-16T06:30:00.000Z' });
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'This interview is scheduled for Wed 16 Dec, 10:30 Gulf time. Submit the scorecard now?Not yetSubmit now',
    );
    expect(screen.queryByRole('button', { name: 'Confirm and submit' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByText(/is scheduled for/)).toBeNull();
    expect(fake.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Submit now' }));
    await user.click(await screen.findByRole('button', { name: 'Submit anyway' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(fake.submit).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      previewId: 'p-medium',
      interviewerUserId: data().interviewerUserId,
    });
  });

  // AIV-P1-274 reverses §12's "Not shown needs no note": it lowers the evidence, so the note says what was missing.
  it('Scenario: Not shown without a note blocks the submit, says what to write and moves focus to the note', async () => {
    fake.submit.mockResolvedValue('updated');
    fake.preview.mockResolvedValue(RATED['Not shown']);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Not shown' }));
    await within(effectCard()).findByText('Stays at 55 of 100 backed by evidence.');
    // The preview says what would lift the weakened evidence.
    expect(
      within(effectCard()).getByText(
        'Retrieval and evaluation counts as a claim until a later round or new evidence shows it.',
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    const note = screen.getAllByLabelText('What you saw or heard')[0] as HTMLTextAreaElement;
    const error = screen.getByText('Write what you asked and what was missing.');
    expect(error.getAttribute('role')).toBe('alert');
    expect(note.getAttribute('aria-describedby')).toContain(error.id);
    expect(document.activeElement).toBe(note);
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();
    expect(fake.submit).not.toHaveBeenCalled();
    // AIV-P1-288: the summary under the button takes the focus back to the note.
    review();
    const fixes = screen.getByRole('list', { name: 'To fix before submitting' });
    (document.activeElement as HTMLElement).blur();
    await user.click(
      within(fixes).getByRole('button', { name: 'Retrieval and evaluation: write what you saw or heard' }),
    );
    expect(document.activeElement).toBe(note);
    // Saved, and it says so beside the error, not instead of it.
    await waitFor(() => expect(fixes.parentElement?.textContent).toContain('Draft saved.'));
    expect(screen.getByText(INCOMPLETE)).toBeTruthy();

    await user.type(note, 'Asked how she measured retrieval quality; she gave no recall figures');
    // Nothing left to fix: the list goes, and the line still says how to finish.
    review();
    expect(screen.queryByRole('list', { name: 'To fix before submitting' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Submit anyway' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(UPDATED)).toBeTruthy();
    expect(screen.queryByText('Write what you asked and what was missing.')).toBeNull();
  });
});

// AIV-P2-006: submitting, with the server action faked; the transaction itself is tests/integration.
const NO_NOTE =
  'Write what you saw or heard before submitting: it is kept with your rating, and logged with any change it makes. For Not shown, write what you asked and what was missing.';
const INCOMPLETE = 'Not submitted: 1 to fix';
const UPDATED = 'Scorecard submitted and logged. Daniel Novak’s assessment has been updated.';

describe('Scenario: Each option states its effect, once (AIV-P1-387)', () => {
  it('the scale sits beside the rating, with what "Not shown" does always visible', () => {
    show();
    const scale = within(document.getElementById('rating-scale') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'What each answer does' }));
    const lines = scale.getAllByRole('term').map((dt) => `${dt.textContent} ${dt.nextElementSibling?.textContent}`);
    expect(lines).toEqual([
      'Strongly shown: adds Medium interview evidence, the most one interviewer’s word can add. Strong needs a second, independent source.',
      'Clearly shown: adds Medium interview evidence, at the level the job needs.',
      'Partly shown: recorded on the scorecard. It adds no evidence and does not raise the backed level.',
      'Not shown: evidence for this competency that no second source has checked no longer counts, neither as backed by evidence nor towards “up to”, until a later round or new evidence shows it. It is recorded as your finding, never as the candidate’s claim.',
      'Asked and answered: Counts as tested: rate the competency below.',
      'Not asked: Adds nothing and leaves a gap to close.',
      'Not answered: Adds nothing and leaves a gap to close.',
    ]);
    // Before the person commits to a rating, "Not shown" says it lowers the evidence: outside the closed fold.
    const consequence = document.getElementById('rating-effect') as HTMLElement;
    expect(consequence.textContent).toMatch(/no longer counts/);
    expect(consequence.closest('[hidden]')).toBeNull();
    expect(document.querySelectorAll('[aria-describedby~="rating-scale"]')).toHaveLength(1);
  });

  it('the meeting summary is its own tab, after the guide and before Submit', () => {
    withSummary('filled');
    const body = document.body.textContent ?? '';
    const at = body.indexOf.bind(body);
    // The summary is the Meeting notes tab, between the guide and the review.
    expect(at('Retrieval and evaluation')).toBeLessThan(at('Meeting summary'));
    expect(at('Meeting summary')).toBeLessThan(at('Submit scorecard'));
  });

  it('source links read in the body face, and "Your own questions" appears once', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'View supporting evidence' }));
    for (const sources of screen.getAllByRole('list', { name: 'Sources' }))
      expect(sources.className).not.toContain('font-mono');
    cleanup();
    const [retrieval, cost] = competencies;
    const bare = [retrieval, { ...cost, questions: [] }] as ScorecardCompetency[];
    show({ competencies: bare, draft: startingDraft(bare, null) });
    card('Cost and reliability');
    expect(screen.getAllByText('Your own questions on this competency')).toHaveLength(1);
  });

  it('Submit opens a preview of the evidence added and sends nothing until Confirm', async () => {
    fake.submit.mockResolvedValue('updated');
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: submit this scorecard' });
    expect(within(preview).getByText('From 55 to 67 of 100 backed by evidence.')).toBeTruthy();
    expect(within(preview).getByRole('link', { name: 'Source: this scorecard' })).toBeTruthy();
    // SAFETY: mutation check: sent from onSubmit, before the confirm -> this expectation failed
    expect(fake.submit).not.toHaveBeenCalled();
    await user.click(within(preview).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog', { name: 'Preview: submit this scorecard' })).toBeNull();
    expect(fake.submit).not.toHaveBeenCalled();
  });

  it('keeps Submit enabled while the card is open, and Escape returns focus to it', async () => {
    const user = userEvent.setup();
    await ready(user);
    const submit = screen.getByRole('button', { name: 'Submit scorecard' });
    await user.click(submit);
    const preview = screen.getByRole('dialog', { name: 'Preview: submit this scorecard' });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    await user.click(within(preview).getByRole('button', { name: 'Keep editing' }));
    expect(document.activeElement).toBe(submit);
    await user.click(submit);
    // Focus starts inside the dialog, never on Confirm; Escape cancels from there.
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Preview: submit this scorecard' })).toBeNull();
    expect(document.activeElement).toBe(submit);
  });
});

describe('Scenario: The selected choice is clear, and small layout faults (AIV-P1-787)', () => {
  it("the line beside the rating is the chosen rating's (F119)", () => {
    show();
    const group = rating('Retrieval and evaluation');
    fireEvent.click(within(group).getByRole('radio', { name: 'Clearly shown' }));
    expect(document.getElementById('rating-effect')?.textContent).toBe(
      'Clearly shown: adds Medium interview evidence, at the level the job needs.',
    );
  });

  it('"Questions by skill" is drawn once, inside the guide tab (F121)', () => {
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={data()} skills={<p>Questions by skill</p>} />
      </IntlProvider>,
    );
    expect(screen.getAllByText('Questions by skill')).toHaveLength(1);
    expect(screen.getByText('Questions by skill').closest('[hidden]')).toBeNull();
    review();
    expect(screen.getByText('Questions by skill').closest('[hidden]')).not.toBeNull();
  });

  it('a finished earlier round says so with a tick and a word (F130)', () => {
    show({ round: 3, doneRounds: [1] });
    const [, one, two] = within(screen.getByRole('list', { name: 'Interview rounds' })).getAllByRole('listitem');
    expect(one?.textContent).toBe('Round 1Completed');
    expect(one?.querySelector('svg')).not.toBeNull();
    expect(two?.textContent).toBe('Round 2Earlier round');
    expect(two?.querySelector('svg')).toBeNull();
  });
});

describe('Scenario: Recommendation panel stays in view (AIV-P1-690)', () => {
  it('its summary is sticky beside the competency from 1100 px', () => {
    show();
    // The summary column stays in view beside the competency (the review is a stage of its own).
    const column = screen.getByRole('heading', { name: 'This scorecard' }).closest('[class*="min-[1100px]:sticky"]');
    expect(column).not.toBeNull();
  });
});

describe('Scenario: Recommendation is not a decision', () => {
  it('a recommendation is one field of the draft', async () => {
    const user = userEvent.setup();
    show();
    review();
    const group = screen.getByRole('radiogroup', { name: 'Next-stage recommendation' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.parentElement?.textContent),
    ).toEqual(['Recommend for the Round 2 shortlist', 'Ask for more evidence first', 'Do not recommend for Round 2']);
    await user.click(within(group).getByRole('radio', { name: 'Recommend for the Round 2 shortlist' }));
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    // The draft is all that is sent: no stage, no decision.
    expect(Object.keys(fake.save.mock.calls.at(-1)?.[0])).toEqual(['interviewId', 'draft', 'interviewerUserId']);
    expect(fake.save.mock.calls.at(-1)?.[0].draft.recommendation).toBe('shortlist');
  });
});

describe('a member who may not change the scorecard', () => {
  it('reads it with every control disabled and no way to save', () => {
    show({ canEdit: false });
    expect(screen.getByText(/^You can read this scorecard but not change it\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save and close' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit scorecard' })).toBeNull();
    // The tabs only move around the page.
    for (const group of screen
      .getAllByRole('radiogroup')
      .filter((g) => !g.textContent?.startsWith('Scorecard sections')))
      expect((group as HTMLFieldSetElement).disabled).toBe(true);
    // Navigation (the list, Previous and Next, folds) stays open to read a scorecard; nothing that changes it does.
    for (const button of screen
      .queryAllByRole('button')
      .filter(
        (b) => !b.hasAttribute('aria-expanded') && !b.closest('nav') && !/^(Previous|Next)$/.test(b.textContent ?? ''),
      ))
      expect((button as HTMLButtonElement).disabled).toBe(true);
    for (const note of screen.getAllByLabelText('What you saw or heard'))
      expect((note as HTMLTextAreaElement).disabled).toBe(true);
  });
});

const PROPOSALS = [
  {
    competencyId: RETRIEVAL,
    name: 'Retrieval and evaluation',
    finding: 'clearly_shown' as const,
    excerpt: NOTE,
    atMs: null,
    note: null,
    question: null,
  },
  {
    competencyId: COST,
    name: 'Cost and reliability',
    finding: 'partly_shown' as const,
    excerpt: 'rolled it back',
    atMs: null,
    note: null,
    question: null,
  },
];
const summary = (status: 'proposed' | 'filled') => ({
  interviewId: '0190d4a2-0000-7000-9000-000000000060',
  canRateAi: false,
  teams: null,
  summary: {
    summaryId: 's-1',
    status,
    unusual: false,
    proposals: status === 'proposed' ? PROPOSALS : [],
    notPlanned: [],
    rated: [],
  },
});
const noteOf = (name: string) =>
  (within(card(name)).getByLabelText('What you saw or heard') as HTMLTextAreaElement).value;
const primary = (name: string, open = review) => {
  open();
  return screen.getByRole('button', { name }).className.includes('bg-action');
};
const withSummary = (status: 'proposed' | 'filled', over: Partial<ScorecardData> = {}) =>
  render(
    <IntlProvider {...intl}>
      <ScorecardClient data={data(over)} summary={summary(status)} />
    </IntlProvider>,
  );

describe('beside the meeting summary (AIV-P1-115, AIV-P2-097)', () => {
  // Mutation check: "Submit scorecard" stayed primary whatever `quietSubmit` said -> this test failed.
  it('"Submit scorecard" is not a primary button while the preview card is open, so the view has one', () => {
    withSummary('proposed');
    expect(primary('Submit scorecard')).toBe(false);
    expect(primary('Fill the scorecard', notes)).toBe(true);
    cleanup();
    withSummary('filled');
    expect(primary('Submit scorecard')).toBe(true);
  });

  // SAFETY: mutation check: dropped `|| leaveBlocked` from the live page's button -> this test failed
  it('waits for a running fill before it leaves for the live page or the list (AIV-P1-196)', async () => {
    const user = userEvent.setup();
    const filling = Promise.withResolvers<{ panel: ReturnType<typeof summary>; draft: null }>();
    fake.fill.mockReturnValue(filling.promise);
    withSummary('proposed');
    notes();
    await user.click(screen.getByRole('button', { name: 'Fill the scorecard' }));
    const start = screen.getByRole('button', { name: 'Open the live page' }) as HTMLButtonElement;
    const close = screen.getByRole('button', { name: 'Save and close' }) as HTMLButtonElement;
    await waitFor(() => expect(start.disabled).toBe(true));
    expect(close.disabled).toBe(true);
    filling.resolve({ panel: summary('filled'), draft: null });
    await waitFor(() => expect(start.disabled).toBe(false));
    expect(close.disabled).toBe(false);
  });

  // AIV-P2-106: the server decides who may act on the summary (loadSummary is null for anyone else); a recruiter may,
  // for the interviewer, with a scorecard they cannot change.
  it('is shown whenever the server gives the summary, also with a read-only scorecard, and not without one', () => {
    withSummary('proposed', { canEdit: false });
    notes();
    expect(screen.getByRole('heading', { name: 'Meeting summary' })).toBeTruthy();
    cleanup();
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={data({ canEdit: false })} summary={null} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('heading', { name: 'Meeting summary' })).toBeNull();
  });

  // AIV-P2-106: a recruiter never gets the draft, so what the interviewer rated comes from the server, ids only.
  it('a recruiter’s panel unticks and flags what the interviewer rated, from the server’s ids', () => {
    const panel = summary('proposed');
    render(
      <IntlProvider {...intl}>
        <ScorecardClient
          data={data({ canEdit: false })}
          summary={{ ...panel, summary: panel.summary && { ...panel.summary, rated: [RETRIEVAL] } }}
        />
      </IntlProvider>,
    );
    notes();
    expect((screen.getByRole('checkbox', { name: /Retrieval and evaluation/ }) as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.getByText(/Already rated on the scorecard/)).toBeTruthy();
  });

  // SAFETY: mutation check: `onFilled` took every competency from the filled draft, not only the ticked ones -> this
  // test failed (Cost and reliability lost its unsaved rating and note)
  it('filling writes the ticked ratings and notes into the form, keeps the rest, and it saves itself', async () => {
    const user = userEvent.setup();
    const draft = startingDraft(competencies, null);
    const [first, second] = draft.competencies;
    if (!first || !second) throw new Error('two competencies expected');
    const own = { ...second, rating: 'strongly_shown' as const, note: 'My own note.' };
    const filledNote = `“${NOTE}”`;
    fake.fill.mockResolvedValue({
      panel: summary('filled'),
      // The stored draft the server filled is behind the form: Lina’s rating of cost is not saved yet.
      draft: { ...draft, competencies: [{ ...first, rating: 'clearly_shown', note: filledNote }, second] },
    });
    withSummary('proposed', { draft: { ...draft, competencies: [first, own] } });
    // Cost and reliability is already rated: unticked by default, so the fill leaves it alone.
    notes();
    expect(
      (screen.getByRole('checkbox', { name: 'Fill this competency: Cost and reliability' }) as HTMLInputElement)
        .checked,
    ).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Fill the scorecard' }));
    expect(fake.fill).toHaveBeenCalledWith({
      interviewId: '0190d4a2-0000-7000-9000-000000000060',
      summaryId: 's-1',
      competencyIds: [RETRIEVAL],
      interviewerUserId: data().interviewerUserId,
    });
    await waitFor(() =>
      expect(
        (within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }) as HTMLInputElement)
          .checked,
      ).toBe(true),
    );
    expect([noteOf('Retrieval and evaluation'), noteOf('Cost and reliability')]).toEqual([filledNote, 'My own note.']);
    expect(
      (within(rating('Cost and reliability')).getByRole('radio', { name: 'Strongly shown' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(screen.getByText('The scorecard is filled from the summary. Check each rating and note.')).toBeTruthy();
    // Nothing was submitted: the interviewer still submits the scorecard (AGENTS.md 1.5).
    expect(fake.submit).not.toHaveBeenCalled();
    await waitFor(() => expect(fake.save).toHaveBeenCalled(), { timeout: 3000 });
  });
});

// AIV-P2-005, AIV-P1-514: "Score if you submit now", with the assessment’s preview faked as it answers for Daniel (55, Supporting).
const EMPTY = 'Rate Retrieval and evaluation to preview how the score would change.';
const UNAVAILABLE = 'Preview unavailable. Your rating is kept and will be applied when you submit.';
const effectCard = () => {
  review();
  return screen.getByRole('heading', { level: 2, name: 'Score if you submit now' }).parentElement as HTMLElement;
};
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const state = (strength: string | null, provenLevel = 0) => ({ strength, provenLevel });
const answer = (from: ReturnType<typeof state>, to: ReturnType<typeof state>, score: [number, number]) => ({
  previewId: `p-${String(to.strength)}`,
  backedScore: { from: score[0], to: score[1] },
  // Not shown takes the claim out of the range too.
  upperBound: { from: 70, to: to.strength === 'claim' ? 58 : 70 },
  changes: from === to ? [] : [{ competencyId: RETRIEVAL, from, to }],
});
const supporting = state('supporting');
const RATED = {
  // A claim already counts zero: weakening it to Claim only leaves the evidence score where it was.
  'Not shown': answer(supporting, state('claim'), [55, 55]),
  'Partly shown': answer(supporting, supporting, [55, 55]),
  'Clearly shown': answer(supporting, state('medium', 3), [55, 67]),
  'Strongly shown': answer(supporting, state('medium', 3), [55, 67]),
};

describe('Scenario: Before any rating', () => {
  it('names the first competency and previews nothing', async () => {
    show();
    expect(within(effectCard()).getByText(EMPTY)).toBeTruthy();
    await wait(500);
    expect(fake.preview).not.toHaveBeenCalled();
  });
});

describe('Scenario Outline: Rating previews the change', () => {
  it.each([
    [
      'Not shown',
      'Evidence weakened',
      'Retrieval and evaluation: Supporting to Claim only.',
      'Stays at 55 of 100 backed by evidence.',
    ],
    [
      'Partly shown',
      'No change',
      'Retrieval and evaluation stays at Supporting.',
      'Stays at 55 of 100 backed by evidence.',
    ],
    [
      'Clearly shown',
      'Evidence strengthened',
      'Retrieval and evaluation: Supporting to Medium.',
      'From 55 to 67 of 100 backed by evidence.',
    ],
    [
      'Strongly shown',
      'Evidence strengthened',
      'Retrieval and evaluation: Supporting to Medium.',
      'From 55 to 67 of 100 backed by evidence.',
    ],
  ] as const)('%s: "%s", "%s", "%s"', async (label, heading, strengthLine, scoreLine) => {
    fake.preview.mockResolvedValue(RATED[label]);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: label }));
    // Scenario: Announced to assistive technology: the score line is a polite live region.
    const score = await within(effectCard()).findByText(scoreLine);
    expect(score.getAttribute('aria-live')).toBe('polite');
    expect(within(effectCard()).getByText(heading)).toBeTruthy();
    expect(within(effectCard()).getByText(strengthLine)).toBeTruthy();
    expect(within(effectCard()).getByText('Before: Observed')).toBeTruthy();
    // AIV-P1-472: the marker the submitted result carries, never "Projection".
    expect(within(effectCard()).getByText('After: Observed')).toBeTruthy();
    expect(within(effectCard()).queryByText('After: Projection')).toBeNull();
    expect(fake.preview).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      ratings: [{ competencyId: RETRIEVAL, rating: label.toLowerCase().replace(' ', '_') }],
    });
  });

  it('a run of ratings is previewed once, for the last; a note typed previews nothing more', async () => {
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    show();
    const group = rating('Retrieval and evaluation');
    await user.click(within(group).getByRole('radio', { name: 'Not shown' }));
    await user.click(within(group).getByRole('radio', { name: 'Clearly shown' }));
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    expect(fake.preview).toHaveBeenCalledTimes(1);
    expect(fake.preview.mock.calls[0]?.[0].ratings).toEqual([{ competencyId: RETRIEVAL, rating: 'clearly_shown' }]);
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), 'Built the set');
    await wait(500);
    expect(fake.preview).toHaveBeenCalledTimes(1);
  });

  it('a new rating shows "Previewing…", never the previous rating’s answer, until its own arrives', async () => {
    const later = Promise.withResolvers();
    fake.preview.mockResolvedValueOnce(RATED['Clearly shown']).mockReturnValueOnce(later.promise);
    const user = userEvent.setup();
    show();
    const group = rating('Retrieval and evaluation');
    await user.click(within(group).getByRole('radio', { name: 'Clearly shown' }));
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    openTab('Interview guide');
    await user.click(within(group).getByRole('radio', { name: 'Not shown' }));
    expect(within(effectCard()).getByText('Previewing…')).toBeTruthy();
    expect(within(effectCard()).queryByText('Evidence strengthened')).toBeNull();
    expect(within(effectCard()).queryByText('From 55 to 67 of 100 backed by evidence.')).toBeNull();
    await waitFor(() => expect(fake.preview).toHaveBeenCalledTimes(2));
    await act(async () => later.resolve(RATED['Not shown']));
    expect(within(effectCard()).getByText('Evidence weakened')).toBeTruthy();
    expect(within(effectCard()).queryByText('Previewing…')).toBeNull();
  });

  it('a competency marked as not tested is not previewed, and with nothing rated the panel is empty again', async () => {
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    for (const button of within(card('Retrieval and evaluation')).getAllByRole('radio', { name: 'Not asked' }))
      await user.click(button);
    expect(within(effectCard()).getByText(EMPTY)).toBeTruthy();
    expect(within(effectCard()).queryByText('From 55 to 67 of 100 backed by evidence.')).toBeNull();
  });
});

describe('Scenario: Preview service fails', () => {
  it.each([
    ['answers that it cannot preview now', () => fake.preview.mockResolvedValue(null)],
    ['fails', () => fake.preview.mockRejectedValue(new Error('offline'))],
  ])('when the preview %s, the panel says so and the rating is kept', async (_, fail) => {
    fail();
    const user = userEvent.setup();
    show();
    const strongly = within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Strongly shown' });
    await user.click(strongly);
    expect((await within(effectCard()).findByText(UNAVAILABLE)).getAttribute('aria-live')).toBe('polite');
    expect((strongly as HTMLInputElement).checked).toBe(true);
  });
});

describe('a member who may not change the scorecard (AIV-P2-005)', () => {
  it('sees no preview panel, and nothing is previewed for them', async () => {
    const draft = startingDraft(competencies, null);
    const rated = {
      ...draft,
      competencies: draft.competencies.map((c) => ({ ...c, rating: 'clearly_shown' as const })),
    };
    show({ canEdit: false, draft: rated });
    expect(screen.queryByRole('heading', { name: 'Score if you submit now' })).toBeNull();
    await wait(500);
    expect(fake.preview).not.toHaveBeenCalled();
  });
});

/** Retrieval rated Clearly shown (previewed), Cost and reliability not tested. */
async function ready(user: ReturnType<typeof userEvent.setup>, note = NOTE, over: Partial<ScorecardData> = {}) {
  fake.preview.mockResolvedValue(RATED['Clearly shown']);
  show(over);
  await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
  if (note) await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), note);
  for (const button of within(card('Cost and reliability')).getAllByRole('radio', { name: 'Not asked' }))
    await user.click(button);
  await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
  // Submitting is a stage of its own, and focus returns to its button only once the stage is shown.
  await user.click(screen.getByRole('radio', { name: 'Review and submit' }));
}

describe('Scenario: Submitting applies the change', () => {
  it('saves the draft, submits it with the preview shown, says so with "See the ranking", and re-reads the page', async () => {
    fake.submit.mockResolvedValue('updated');
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(UPDATED)).toBeTruthy();
    expect(fake.save).toHaveBeenCalled();
    // Only the interview and the preview the person saw: the ratings are the saved draft’s, and no stage is sent.
    expect(fake.submit).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      previewId: 'p-medium',
      interviewerUserId: data().interviewerUserId,
    });
    expect(screen.getByRole('link', { name: 'See the ranking' }).getAttribute('href')).toBe(
      '/app/jobs/j-ai/candidates',
    );
    expect(fake.refresh).toHaveBeenCalled();
  });

  it('a rating with no note blocks the submit and says why, on that note', async () => {
    const user = userEvent.setup();
    await ready(user, '');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    const note = within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard');
    expect(within(card('Retrieval and evaluation')).getByRole('alert').textContent).toBe(NO_NOTE);
    expect(note.getAttribute('aria-invalid')).toBe('true');
    expect(fake.submit).not.toHaveBeenCalled();
  });

  it('with every competency not tested there is no preview to send', async () => {
    fake.submit.mockResolvedValue('unchanged');
    const user = userEvent.setup();
    show();
    for (const name of ['Retrieval and evaluation', 'Cost and reliability'])
      for (const button of within(card(name)).getAllByRole('radio', { name: 'Not asked' })) await user.click(button);
    review();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText('Scorecard submitted. Daniel Novak’s assessment is unchanged.')).toBeTruthy();
    expect(fake.submit).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      previewId: null,
      interviewerUserId: data().interviewerUserId,
    });
  });
});

const FAILED = 'Could not submit. Your ratings are saved.';

// AIV-P1-784, F118 and F122.
describe('Scenario: The submit names a missing recommendation and previews it with the new range', () => {
  const none = { draft: startingDraft(competencies, null) };

  // SAFETY: mutation check: dropped the recommendation from submit's ask -> this test failed (the preview opened unasked)
  it('asks when only the recommendation is missing, "Go back" sends nothing, and "Submit anyway" previews "None chosen"', async () => {
    const user = userEvent.setup();
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    show(none);
    for (const name of ['Retrieval and evaluation', 'Cost and reliability']) {
      await user.click(within(rating(name)).getByRole('radio', { name: 'Clearly shown' }));
      await user.type(within(card(name)).getByLabelText('What you saw or heard'), NOTE);
    }
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.getByRole('alert').textContent).toContain('No recommendation is chosen. Submit anyway?');
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/No recommendation is chosen/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Submit anyway' }));
    expect(within(screen.getByRole('dialog')).getByText('None chosen')).toBeTruthy();
    expect(fake.submit).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: left the ask open in change -> this test failed ("No recommendation is chosen", untrue)
  it('choosing one while it asks takes the question away', async () => {
    const user = userEvent.setup();
    await ready(user, NOTE, none);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.getByText(/No recommendation is chosen/)).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Ask for more evidence first' }));
    expect(screen.queryByText(/No recommendation is chosen/)).toBeNull();
    expect(fake.submit).not.toHaveBeenCalled();
  });

  it('names both in one question when a competency is not rated either', async () => {
    const user = userEvent.setup();
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    show(none);
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    expect(screen.getByRole('alert').textContent).toContain(
      '1 of 2 competencies is not rated, and no recommendation is chosen. Submit anyway?',
    );
  });

  // SAFETY: mutation check: took the "up to" from the assessment before the ratings -> this test failed (up to 70)
  it('the preview shows the recommendation and the range after a Not shown, which lowers "up to"', async () => {
    const user = userEvent.setup();
    fake.preview.mockResolvedValue(RATED['Not shown']);
    show({ draft: { ...startingDraft(competencies, null), recommendation: 'not_recommended' } });
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Not shown' }));
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    await within(effectCard()).findByText('Stays at 55 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Submit anyway' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Do not recommend for Round 2')).toBeTruthy();
    expect(dialog.getAllByText(/up to 58/i).length).toBeGreaterThan(0);
    expect(dialog.queryByText(/up to 70/i)).toBeNull();
    expect((await axe.run(screen.getByRole('dialog'))).violations).toEqual([]);
  });
});

const guidePage = (over: Partial<ScorecardData>) => (
  <IntlProvider {...intl}>
    <ScorecardClient data={data(over)} />
  </IntlProvider>
);

// AIV-P1-784, F113.
describe('Scenario: "No guide yet" is resolved from the scorecard', () => {
  const bare = competencies.map((c) => ({ ...c, questions: [] }));
  const none = { guide: null, competencies: bare, draft: startingDraft(bare, null) };
  // SAFETY: mutation check: the new questions replaced the draft, not joined it -> this test failed (the note was gone)
  it('suggests questions on a click, and they join the form with the unsaved note and rating kept', async () => {
    fake.suggest.mockResolvedValue({ status: 'suggested', resultId: 'r1', stale: false, gaps: [] });
    const user = userEvent.setup();
    const { rerender } = render(guidePage(none));
    expect(fake.suggest).not.toHaveBeenCalled();
    await user.type(within(card('Cost and reliability')).getByLabelText('What you saw or heard'), NOTE);
    await user.click(within(rating('Cost and reliability')).getByRole('radio', { name: 'Clearly shown' }));
    await user.click(screen.getByRole('button', { name: 'Suggest questions' }));
    expect(fake.suggest).toHaveBeenCalledExactlyOnceWith({ candidateId: data().candidateId, jobId: data().jobId });
    await waitFor(() => expect(fake.refresh).toHaveBeenCalled());
    // The page reads them again and hands them to the open form.
    rerender(guidePage({ guide: null }));
    expect(
      within(card('Cost and reliability')).getByText(
        'In the March incident, what did you do in the first thirty minutes?',
      ),
    ).toBeTruthy();
    expect(noteOf('Cost and reliability')).toBe(NOTE);
    expect(
      (within(rating('Cost and reliability')).getByRole('radio', { name: 'Clearly shown' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(screen.queryByText(/^No guide yet\./)).toBeNull();
  });

  // SAFETY: mutation check: rebuildDraft without the unnamed mark -> this test failed (the ignored rating counted)
  it('"Not asked" set before there were questions stays, so an ignored rating never starts to count', async () => {
    fake.suggest.mockResolvedValue({ status: 'suggested', resultId: 'r1', stale: false, gaps: [] });
    const user = userEvent.setup();
    const { rerender } = render(guidePage(none));
    await user.click(within(rating('Cost and reliability')).getByRole('radio', { name: 'Not shown' }));
    await user.click(within(card('Cost and reliability')).getByRole('radio', { name: 'Not asked' }));
    await user.click(screen.getByRole('button', { name: 'Suggest questions' }));
    rerender(guidePage({ guide: null }));
    expect(within(card('Cost and reliability')).getByText('Not assessed in this round · stays a gap')).toBeTruthy();
  });

  // SAFETY: mutation check: merged whatever the page read -> this test failed (an empty draft was saved)
  it('a page that reads no competencies meanwhile never empties the form', async () => {
    vi.useFakeTimers();
    const { rerender } = render(guidePage({}));
    rateCost();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    fake.save.mockClear();
    rerender(guidePage({ competencies: [] }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(fake.save).not.toHaveBeenCalled();
  });

  it('says why none came, and offers nothing to who may not fill it in or before an assessment', async () => {
    fake.suggest.mockResolvedValue({ status: 'waiting' });
    render(guidePage(none));
    await userEvent.click(screen.getByRole('button', { name: 'Suggest questions' }));
    expect(await screen.findByText(/^Today’s AI allowance is used up\./)).toBeTruthy();
    for (const over of [{ canEdit: false }, { assessed: null }]) {
      cleanup();
      render(guidePage({ ...none, ...over }));
      expect(screen.getByText(/^No guide yet\./)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Suggest questions' })).toBeNull();
    }
  });
});

// AIV-P1-784, F123.
describe('Scenario: Round 1 leads to Round 2 on the confirmation', () => {
  const done = {
    submitted: true,
    canEdit: false,
    draft: { ...startingDraft(competencies, null), recommendation: 'shortlist' as const },
  };
  const nextRound = { interviewId: 'i-1', after: 1, round: 2, name: null };

  it('offers "Plan Round 2" to who may plan it, says what happened and where to give it a time', async () => {
    fake.plan.mockResolvedValue('planned');
    show({ ...done, mayPlan: true, nextRound });
    review();
    expect(screen.queryByText(/If the job goes on to Round 2/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Plan Round 2' }));
    expect(fake.plan).toHaveBeenCalledWith('i-1');
    expect(await screen.findByText(/Next round planned, not scheduled yet\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Schedule it' }).getAttribute('href')).toBe(
      `/app/jobs/${data().jobId}/interviews`,
    );
  });

  it('tells an interviewer who plans it, and nothing when they did not recommend the person', () => {
    show({ ...done, mayPlan: false });
    review();
    expect(screen.queryByRole('button', { name: 'Plan Round 2' })).toBeNull();
    expect(screen.getByText('If the job goes on to Round 2, an admin or a recruiter plans it.')).toBeTruthy();
    cleanup();
    show({ ...done, mayPlan: false, draft: { ...done.draft, recommendation: 'more_evidence' } });
    review();
    expect(screen.queryByText(/If the job goes on to Round 2/)).toBeNull();
  });
});

// AIV-P1-784, F115, F117 and F129.
describe('Scenario: The same count everywhere, and links that land where they say', () => {
  const other = { ...(competencies[0] as ScorecardCompetency), competencyId: 'c-other', name: 'Python', other: true };
  const all = [...competencies, other];

  it('the tab, the summary and the position count this round’s competencies only', async () => {
    show({ competencies: all, draft: startingDraft(all, null) });
    fireEvent.click(within(rating('Python')).getAllByRole('radio')[1] as HTMLElement);
    expect(screen.getByText('Other competency 1 of 1')).toBeTruthy();
    // Rated outside the round: counted nowhere as one of its own.
    expect(screen.getByRole('radio', { name: /^Interview guide.*0\/2/ })).toBeTruthy();
    expect(screen.getByText('0 of 2 competencies rated')).toBeTruthy();
    rating('Cost and reliability');
    expect(screen.getByText('Competency 2 of 2')).toBeTruthy();
  });

  it('"Upload transcript" opens the notes with the upload button focused', async () => {
    withSummary('filled');
    await userEvent.click(screen.getByRole('button', { name: 'Upload transcript' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Upload transcript \(/ }));
  });

  it('"Upload transcript" goes to the panel’s title while a summary waits for a decision', async () => {
    withSummary('proposed');
    await userEvent.click(screen.getByRole('button', { name: 'Upload transcript' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Meeting summary' }));
  });

  it('opens on Review and submit when the live interview ended', () => {
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={data()} tab="review" />
      </IntlProvider>,
    );
    expect((screen.getByRole('radio', { name: 'Review and submit' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Submit scorecard' })).toBeTruthy();
  });
});

// Its bar's line, not the ring above it, which has the same word.
const scoreLine = (label: string) => screen.getByText(label, { selector: 'span.text-meta' }).parentElement?.textContent;
// AIV-P1-801, R23
it('the score after submitting is a projection until it is submitted; the one now is observed', async () => {
  await ready(userEvent.setup());
  expect(scoreLine('after')).toContain('Projection');
  expect(scoreLine('after')).not.toContain('Observed');
  expect(scoreLine('now')).toContain('Observed');
});

// AIV-P1-801, R22: Submit was disabled while the draft autosaved, so a press right after a choice was lost.
describe('Scenario: R22 Submit is not lost while the draft saves', () => {
  // SAFETY: mutation check: saved at once on leaving, beside the running save -> this test failed (2 calls before it ended)
  it('leaving while a save runs sends the newer draft only after it', async () => {
    const user = userEvent.setup();
    const { unmount } = show();
    review();
    const autosave = Promise.withResolvers<boolean>();
    fake.save.mockReset().mockReturnValueOnce(autosave.promise).mockResolvedValue(true);
    await user.click(screen.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledOnce(), { timeout: 3000 });
    await user.click(screen.getByRole('radio', { name: 'Do not recommend for Round 2' }));
    unmount();
    expect(fake.save).toHaveBeenCalledOnce();
    await act(async () => autosave.resolve(true));
    expect(fake.save).toHaveBeenCalledTimes(2);
    expect(fake.save.mock.calls.at(-1)?.[0].draft.recommendation).toBe('not_recommended');
  });

  it('opens the confirm card when pressed during the autosave, and one confirm submits once', async () => {
    fake.submit.mockResolvedValue('updated');
    const user = userEvent.setup();
    await ready(user);
    const autosave = Promise.withResolvers<boolean>();
    fake.save.mockReset().mockReturnValueOnce(autosave.promise).mockResolvedValue(true);
    await user.click(screen.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledOnce(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    const confirm = screen.getByRole('button', { name: 'Confirm and submit' });
    expect(fake.submit).not.toHaveBeenCalled();
    await user.click(confirm);
    // SAFETY: mutation check: removed the wait for the running save in useScorecardController's save -> this test failed
    // (a second save was sent beside the first, which could land last and put the older draft back)
    expect(fake.save).toHaveBeenCalledOnce();
    expect(fake.submit).not.toHaveBeenCalled();
    autosave.resolve(true);
    expect(await screen.findByText(UPDATED)).toBeTruthy();
    expect(fake.save).toHaveBeenCalledTimes(2);
    expect(fake.save.mock.calls.at(-1)?.[0].draft.recommendation).toBe('shortlist');
    expect(fake.submit).toHaveBeenCalledOnce();
  });
});

describe('Scenario: Double submit, and a submit that fails', () => {
  it('"already" says "Already submitted" as submitted, with the ranking, and Submit stays disabled', async () => {
    fake.submit.mockResolvedValue('already');
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText('Already submitted')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See the ranking' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Submit scorecard' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    ['submitted', 'Already submitted'],
    ['closed', 'Not submitted. This interview was cancelled.'],
  ] as const)('a draft save refused as %s says "%s", and nothing is submitted', async (saved, text) => {
    fake.save.mockResolvedValue(saved);
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(fake.submit).not.toHaveBeenCalled();
    expect(fake.refresh).toHaveBeenCalled();
  });

  // AIV-P2-213: handed over while the page was open. Said where the person is typing, not only on submit.
  it('a draft save refused because the interview has a new interviewer says to reload', async () => {
    fake.save.mockResolvedValue('newInterviewer');
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    expect(
      await screen.findByText(
        'Not saved. This interview has a new interviewer. Reload the page. What you typed here is not kept.',
        {},
        { timeout: 3000 },
      ),
    ).toBeTruthy();
  });

  // SAFETY: mutation check: sent `data.interviewerUserId` instead of the one kept with the draft in useScorecardController
  // -> this test failed (the words of the person who left were saved as the new interviewer's)
  it('a page read again after a hand-over still saves its words as the first interviewer’s', async () => {
    const user = userEvent.setup();
    const { rerender } = show();
    rerender(
      <IntlProvider {...intl}>
        <ScorecardClient data={data({ interviewerUserId: '0190d4a2-0000-7000-9000-0000000000a2' })} />
      </IntlProvider>,
    );
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await waitFor(() => expect(fake.save).toHaveBeenCalled(), { timeout: 3000 });
    expect(fake.save.mock.calls.at(-1)?.[0].interviewerUserId).toBe(data().interviewerUserId);
  });

  it.each([
    ['failed', FAILED],
    ['changed', 'The assessment changed since this preview. Check the new preview, then submit again.'],
    ['notAssessed', 'Not submitted. Daniel Novak has no assessment to change yet.'],
    ['rubricChanged', 'Not submitted. The job’s scoring guide changed after this interview was planned.'],
    ['notHeld', 'Not submitted. This interview has not been held yet.'],
    ['closed', 'Not submitted. This interview was cancelled.'],
    [
      'newInterviewer',
      'Not submitted. This interview has a new interviewer. Reload the page to see their scorecard. What you typed here is not kept.',
    ],
  ] as const)('"%s" says "%s"', async (outcome, text) => {
    fake.submit.mockResolvedValue(outcome);
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See the ranking' })).toBeNull();
  });

  it('a submit whose save is refused for a new interviewer says so beside Submit, and sends nothing', async () => {
    fake.save.mockResolvedValue('newInterviewer');
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(
      await screen.findByText(
        'Not submitted. This interview has a new interviewer. Reload the page to see their scorecard. What you typed here is not kept.',
      ),
    ).toBeTruthy();
    expect(fake.submit).not.toHaveBeenCalled();
  });

  it('a submit the network drops says "Not submitted" and keeps the form', async () => {
    fake.submit.mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    await ready(user);
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' })).toBeTruthy();
  });
});

describe('a submitted scorecard', () => {
  it('reads as submitted, with no way to change it and a way to the ranking', () => {
    show({ canEdit: false, submitted: true });
    expect(screen.getByText('This scorecard is submitted. It can no longer change.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit scorecard' })).toBeNull();
    review();
    expect(screen.getByRole('link', { name: 'See the ranking' })).toBeTruthy();
    // Reopened, not just submitted here: no confirmation is announced again.
    expect(screen.queryByText('Already submitted')).toBeNull();
  });
});

describe('waiting for the preview (AIV-P2-006)', () => {
  // SAFETY: mutation check: dropped `previewBlock` from the button’s disabled -> this test failed (it was enabled).
  it('with a rating, Submit is disabled and says why until its preview is ready, and while it is unavailable', async () => {
    const later = Promise.withResolvers();
    fake.preview.mockReturnValueOnce(later.promise);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    review();
    const submit = screen.getByRole('button', { name: 'Submit scorecard' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect(screen.getByText('Submitting waits for the preview of your ratings.').id).toBe(
      submit.getAttribute('aria-describedby'),
    );
    await waitFor(() => expect(fake.preview).toHaveBeenCalled());
    await act(async () => later.resolve(null));
    expect(submit.disabled).toBe(true);
    expect(screen.getByText('Submitting needs the preview of your ratings, which is unavailable now.')).toBeTruthy();
  });
});

describe('the note limit', () => {
  it('a note takes 1,000 characters at most, with its count under it', async () => {
    const user = userEvent.setup();
    show();
    const note = within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard');
    expect(note.getAttribute('maxlength')).toBe('1000');
    await user.type(note, 'Built it');
    expect(within(card('Retrieval and evaluation')).getByText('8 of 1,000 characters')).toBeTruthy();
  });
});

describe('Scenario: A video round offers the live interview page (AIV-P1-196)', () => {
  it('offers the live page for an open video round only, saving the draft before it opens the page', async () => {
    const saving = Promise.withResolvers<boolean>();
    fake.save.mockReturnValue(saving.promise);
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Open the live page' }));
    // SAFETY: mutation check: pushed before awaiting the save in saveAndGo -> this test failed
    expect(fake.push).not.toHaveBeenCalled();
    saving.resolve(true);
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith(`/app/interviews/${data().interviewId}/live`));
    cleanup();
    // In person or by phone (AIV-P2-095): no call, so no live page.
    show({ video: false });
    expect(screen.queryByRole('button', { name: 'Open the live page' })).toBeNull();
    cleanup();
    show({ submitted: true, canEdit: false });
    expect(screen.queryByRole('button', { name: 'Open the live page' })).toBeNull();
  });

  it('says "video" only with a meeting link (AIV-P1-784)', () => {
    show({ meetingTool: 'teams', meetingUrl: 'https://teams.live.com/meet/9300000000000' });
    expect(screen.getByRole('button', { name: 'Start video interview' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the live page' })).toBeNull();
  });
});

describe('the page while it loads (AIV-P1-202)', () => {
  it('draws the shared header with its breadcrumb before the data arrives', () => {
    render(
      <IntlProvider {...intl}>
        <ScorecardState view={{ status: 'loading' }} />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Interview scorecard' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Interviews');
  });

  it('draws it when the read fails too', () => {
    render(
      <IntlProvider {...intl}>
        <ScorecardState view={{ status: 'error', onRetry: vi.fn() }} />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Interview scorecard' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Interviews');
  });
});

describe('the meeting link (AIV-P1-197)', () => {
  // SAFETY: mutation check: showed the "saved" line whatever the viewer saw -> this test failed (a recruiter saw it too)
  it('tells a viewer who may not see the link only that one is saved', () => {
    show({ meetingUrl: null, meetingTool: 'teams', canEdit: false });
    expect(screen.getByText('Teams meeting link saved')).toBeTruthy();
    cleanup();
    show({ meetingUrl: 'https://teams.live.com/meet/9300000000000', meetingTool: 'teams' });
    expect(screen.queryByText('Teams meeting link saved')).toBeNull();
    expect(document.body.innerHTML).not.toContain('teams.live.com');
  });
});

describe('Scenario: The scorecard returns to where it was opened from (AIV-P1-710)', () => {
  it('opened from a job: its breadcrumb names the job, "Save and close" returns to the job\'s Interviews tab, and the live page keeps the origin', async () => {
    const d = data();
    const origin = { kind: 'job', jobId: d.jobId } as const;
    const trail = resolveOrigin(origin, { ...d, profileHref: '/p' });
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={d} trail={trail} from={encodeOrigin(origin)} />
      </IntlProvider>,
    );
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(crumbs.getByRole('link', { name: 'Jobs' }).getAttribute('href')).toBe('/app/jobs');
    expect(crumbs.getByRole('link', { name: 'Interviews' }).getAttribute('href')).toBe(
      `/app/jobs/${d.jobId}/interviews`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith(`/app/jobs/${d.jobId}/interviews`));
    fake.push.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Open the live page' }));
    await waitFor(() =>
      expect(fake.push).toHaveBeenCalledWith(`/app/interviews/${d.interviewId}/live?from=${encodeOrigin(origin)}`),
    );
  });
});

const showFrom = (origin: Parameters<typeof resolveOrigin>[0]) => {
  const d = data();
  const trail = resolveOrigin(origin, { ...d, profileHref: `/app/candidates/${d.candidateId}` });
  render(
    <IntlProvider {...intl}>
      <ScorecardClient data={d} trail={trail} {...(origin && { from: encodeOrigin(origin) })} />
    </IntlProvider>,
  );
  return d;
};
const crumbs = () =>
  [...screen.getByRole('navigation', { name: 'Breadcrumb' }).querySelectorAll('li')].map((li) =>
    li.textContent?.replace(/^\W+/, ''),
  );

describe('Scenario D, E, G: the profile, a direct link and a job that is gone (AIV-P1-710)', () => {
  it('from a job, the breadcrumb is Jobs, the job title, Interviews, the round', () => {
    const d = showFrom({ kind: 'job', jobId: data().jobId });
    expect(crumbs()).toEqual(['Jobs', d.job, 'Interviews', 'Round 1 scorecard']);
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
        .getByRole('link', { name: d.job })
        .getAttribute('href'),
    ).toBe(`/app/jobs/${d.jobId}/candidates`);
  });

  it('from a profile, it names the person once and "Save and close" returns to the profile', async () => {
    const d = showFrom({ kind: 'candidate', personId: data().candidateId });
    expect(crumbs()).toEqual(['Candidates', d.candidate, 'Round 1 scorecard']);
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith(`/app/candidates/${d.candidateId}`));
  });

  it('with no origin, it is Interviews and the round', () => {
    showFrom(null);
    expect(crumbs()).toEqual(['Interviews', 'Round 1 scorecard']);
  });

  it('access revoked while the page is open: "Save and close" goes to Interviews with the note, never to the job', async () => {
    fake.save.mockResolvedValue('gone');
    showFrom({ kind: 'job', jobId: data().jobId });
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(fake.push.mock.calls).toEqual([['/app/interviews?gone=job']]));
  });

  it('an autosave refused for the same reason goes there too, and never says "Try again"', async () => {
    fake.save.mockResolvedValue('gone');
    showFrom({ kind: 'job', jobId: data().jobId });
    await userEvent.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Partly shown' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith('/app/interviews?gone=job'), { timeout: 5000 });
    expect(screen.queryByText(/We could not save your draft/)).toBeNull();
  });

  it('a submit refused for the same reason goes there and submits nothing', async () => {
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    const user = userEvent.setup();
    showFrom({ kind: 'job', jobId: data().jobId });
    for (const name of ['Retrieval and evaluation', 'Cost and reliability']) {
      await user.click(within(rating(name)).getByRole('radio', { name: 'Clearly shown' }));
      await user.type(within(card(name)).getByLabelText('What you saw or heard'), 'ok');
    }
    // The preview is ready: a submit waits for it.
    await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.');
    await user.click(screen.getByRole('button', { name: 'Submit scorecard' }));
    fake.save.mockResolvedValue('gone');
    await user.click(screen.getByRole('button', { name: 'Confirm and submit' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith('/app/interviews?gone=job'));
    expect(fake.submit).not.toHaveBeenCalled();
  });
});

// AIV-P1-714, AIV-P1-715, AIV-P1-716: the compact header, the tabs and the three zones.
describe('Scenario: A shorter, focused interview scorecard (AIV-P1-714)', () => {
  it('the first question comes before the summary, the score and every tool, at the top of the guide', () => {
    show();
    const body = document.body.textContent ?? '';
    const first = body.indexOf('How was the 71% measured');
    expect(first).toBeGreaterThan(0);
    for (const later of ['Score impact hidden', 'Tools', 'Score if you submit now'])
      expect(first, later).toBeLessThan(body.indexOf(later));
    // One competency at a time: the other's questions are not drawn.
    expect(body).not.toContain('In the March incident');
    expect(screen.getByText('Question 1 of 2')).toBeTruthy();
  });

  it('the list shows each competency with its weight, completion, evidence gap and questions left', () => {
    show();
    const list = within(screen.getByRole('navigation', { name: 'Competencies' }));
    expect(list.getByRole('button', { name: /^Retrieval and evaluation/ }).textContent).toContain('weight 20%');
    expect(list.getByRole('button', { name: /^Retrieval and evaluation/ }).textContent).toContain('2 questions left');
    expect(list.getByRole('button', { name: /^Retrieval and evaluation/ }).textContent).toContain('Claim to test');
    expect(list.getByRole('button', { name: /^Retrieval and evaluation/ }).getAttribute('aria-current')).toBe('true');
  });

  it('the score stays hidden while interviewing, and "View score impact" opens the review', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByText('Score impact hidden during the interview')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View score impact' }));
    expect((screen.getByRole('radio', { name: 'Review and submit' }) as HTMLInputElement).checked).toBe(true);
  });

  it('says "No guide yet" and still lets the interviewer rate and take notes', () => {
    show({ guide: null, competencies: competencies.map((c) => ({ ...c, questions: [] })) });
    expect(screen.getByText(/^No guide yet\./)).toBeTruthy();
    expect(within(rating('Retrieval and evaluation')).getAllByRole('radio')).toHaveLength(4);
  });

  it('on a narrow screen it is one column with a competency dropdown and the tabs Interview guide, My questions, Notes, Review', () => {
    const match = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => match);
    try {
      show();
      expect(
        within(screen.getByRole('radiogroup', { name: 'Scorecard sections' }))
          .getAllByRole('radio')
          .map((r) => r.parentElement?.textContent),
      ).toEqual(['Interview guide', 'My questions', 'Notes', 'Review']);
      expect(screen.getByRole('combobox', { name: 'Competencies' })).toBeTruthy();
      expect(screen.queryByRole('navigation', { name: 'Competencies' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Next and Previous move between competencies', async () => {
    const user = userEvent.setup();
    show();
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('region', { name: /^Cost and reliability/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // AIV-P1-774: marking or rating starts no call, so the button never turns into "Resume".
  it('a Video round still offers the live page after a mark and a rating', async () => {
    const user = userEvent.setup();
    show();
    const [notAsked] = within(card('Retrieval and evaluation')).getAllByRole('radio', { name: 'Not asked' });
    if (!notAsked) throw new Error('fixture');
    await user.click(notAsked);
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Partly shown' }));
    expect(screen.getByRole('button', { name: 'Open the live page' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resume video interview' })).toBeNull();
    cleanup();
    show({ video: false });
    expect(screen.queryByRole('button', { name: /video interview/ })).toBeNull();
  });
});

describe('Scenario: Review and submit (AIV-P1-716)', () => {
  it('lists what is assessed, covered and not rated, with an Edit link to the competency', async () => {
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Partly shown' }));
    await user.click(screen.getByRole('radio', { name: 'Review and submit' }));
    expect(screen.getByText('1 of 2 competencies assessed')).toBeTruthy();
    expect(screen.getByText('0 of 4 questions asked and answered · 4 not asked or not answered')).toBeTruthy();
    expect(screen.getByText(/^1 competency not rated/)).toBeTruthy();
    // Thin evidence is a gap to close, not a reason to reject.
    expect(screen.getByText(/A gap to close, not a reason to reject\.$/)).toBeTruthy();
    expect(
      screen.getByText('Submitting saves your ratings and updates the evidence. It does not advance or reject anyone.'),
    ).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Edit Cost and reliability' })[0] as HTMLElement);
    expect(screen.getByRole('region', { name: /^Cost and reliability/ })).toBeTruthy();
    expect(document.activeElement?.id).toBe(`note-${COST}`);
  });

  it('after submitting it offers the way back and the ranking, and changes no stage', () => {
    show({ submitted: true, canEdit: false });
    review();
    expect(screen.getByRole('link', { name: 'Back to Interviews' }).getAttribute('href')).toBe('/app/interviews');
    expect(screen.getByRole('link', { name: 'Open ranking' }).getAttribute('href')).toBe('/app/jobs/j-ai/candidates');
  });
});

describe('Scenario: Add a live task on demand (AIV-P1-715)', () => {
  it('reserves no live task panel until "+ Add live task" is chosen', async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={data()} liveTasks={[]} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('heading', { name: 'Live task' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '+ Add live task' }));
    expect(screen.getByRole('heading', { name: 'Live task' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ Add live task' })).toBeNull();
  });
});

describe("Scenario G: an origin that is not this interview's (AIV-P1-710)", () => {
  it('falls back to Interviews and says the job is no longer available, naming no job', async () => {
    const d = data();
    const trail = resolveOrigin(
      { kind: 'job', jobId: '0190d4a2-0000-7000-9000-0000000000ff' },
      { ...d, profileHref: '/p' },
    );
    render(
      <IntlProvider {...intl}>
        <ScorecardClient data={d} trail={trail} />
      </IntlProvider>,
    );
    expect(screen.getByText('That job is no longer available to you.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith('/app/interviews'));
  });
});

describe('the audit trail (AIV-P1-046, AIV-P1-715)', () => {
  it('is behind "Audit history" in the summary, saying who made each change', async () => {
    render(
      <IntlProvider {...intl}>
        <ScorecardClient
          data={data()}
          history={[
            {
              kind: 'assessed',
              at: '2026-11-10T09:00:00.000Z',
              actor: { kind: 'credalent' },
              from: null,
              to: 55,
              cause: null,
            },
          ]}
        />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByText('Audit history'));
    const trail = screen.getByRole('region', { name: 'Audit trail' });
    expect(within(trail).getByRole('listitem').textContent).toContain('· by Credalent');
  });
});

describe('Scenario: No question is not "covered" (AIV-P1-774)', () => {
  it('says none is written, and counts what is left to rate the same way everywhere', async () => {
    const [retrieval, cost] = competencies;
    if (!retrieval || !cost) throw new Error('fixture');
    const user = userEvent.setup();
    const planned = [retrieval, { ...cost, questions: [] }];
    show({ competencies: planned, draft: startingDraft(planned, null) });
    openTab('Interview guide');
    const row = screen.getByRole('button', { name: /^Cost and reliability/ });
    expect(row.textContent).toContain('No question written yet');
    expect(row.textContent).not.toContain('All questions covered');
    expect(screen.getByText('2 competencies left to rate')).toBeTruthy();
    for (const radio of within(card('Retrieval and evaluation')).getAllByRole('radio', { name: 'Not asked' }))
      await user.click(radio);
    // Not tested: neither "left to rate" here nor "not rated" in the review.
    expect(screen.getByText('1 competency left to rate')).toBeTruthy();
  });
});

describe('Scenario: The scorecard says why it cannot submit (AIV-P1-774)', () => {
  const NOT_STARTED =
    'This interview has not been marked as started, so your ratings cannot be previewed or submitted yet. Your rating is kept as a draft.';

  it('says the interview has not been started, offers to start it and promises nothing on submit', async () => {
    fake.preview.mockResolvedValue('notHeld');
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    await user.type(within(card('Retrieval and evaluation')).getByLabelText('What you saw or heard'), NOTE);
    expect(await within(effectCard()).findByText(NOT_STARTED)).toBeTruthy();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    expect(screen.getByText('Start the interview before you submit.')).toBeTruthy();
    await user.click(within(effectCard()).getByRole('button', { name: 'Start interview' }));
    // Starting reloads this same page: what was typed is still there, and saved.
    await waitFor(() => expect(fake.start).toHaveBeenCalledWith(data().interviewId, undefined));
    expect(fake.save.mock.calls.at(-1)?.[0]).toMatchObject({
      draft: { competencies: [{ note: NOTE }, expect.anything()] },
    });
    expect(noteOf('Retrieval and evaluation')).toBe(NOTE);
    expect(fake.submit).not.toHaveBeenCalled();
  });

  // Point 5: once started, the same ratings are asked for again, so the refusal does not stay on screen.
  it('previews the same ratings again once the interview has started', async () => {
    fake.preview.mockResolvedValue('notHeld');
    const user = userEvent.setup();
    const view = show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    expect(await within(effectCard()).findByText(NOT_STARTED)).toBeTruthy();
    fake.preview.mockResolvedValue(RATED['Clearly shown']);
    view.rerender(
      <IntlProvider {...intl}>
        <ScorecardClient data={data({ started: true })} />
      </IntlProvider>,
    );
    expect(await within(effectCard()).findByText('From 55 to 67 of 100 backed by evidence.')).toBeTruthy();
    expect(fake.preview).toHaveBeenCalledTimes(2);
  });

  it('any other preview failure still reads "Preview unavailable"', async () => {
    fake.preview.mockResolvedValue(null);
    const user = userEvent.setup();
    show();
    await user.click(within(rating('Retrieval and evaluation')).getByRole('radio', { name: 'Clearly shown' }));
    expect(await within(effectCard()).findByText(UNAVAILABLE)).toBeTruthy();
    expect(within(effectCard()).queryByRole('button', { name: 'Start interview' })).toBeNull();
  });
});
