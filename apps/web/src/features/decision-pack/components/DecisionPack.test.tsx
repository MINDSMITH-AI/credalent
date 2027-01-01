// @vitest-environment jsdom
import type { MemberSummary } from '@credalent/decisions';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  factsForm,
  type CardSummary,
  type ClientLinks,
  type FactsView,
  type NoteView,
  type PackPage,
  type RecordView,
  type ShareView,
} from '../domain/pack.ts';
import type { ResultsView } from '../domain/resultsReport.ts';
import { DecisionPack } from './DecisionPack.tsx';
import { LinksAndAccess } from './ShareWithClient.tsx';
import { TopSummary } from './TopSummary.tsx';

// AIV-P1-139 and AIV-P2-011: the pack page. Synthetic cast and ids only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const [JOB, PACK, REPO, CV, NOTE] = [id(1), id(2), id(20), id(21), id(22)];
const at = new Date('2026-11-17T08:00:00.000Z');
const facts = {
  itemId: null,
  label: 'Assessment',
  quote: 'Work meets the need on competencies holding 60%',
  claim: false,
};
const sara: MemberSummary = {
  strengths: [
    {
      text: 'Checked evidence on the heaviest competencies; 412 of 460 commits in her eval harness.',
      citations: [{ itemId: REPO, label: 'llm-eval-harness', quote: 'authored 412 of 460 commits', claim: false }],
    },
  ],
  risks: [
    {
      text: 'Cost reduction and Arabic work are claims with nothing to inspect.',
      citations: [{ itemId: CV, label: 'CV', quote: 'cut the cost per request by 38%', claim: true }],
    },
  ],
  round1: {
    text: 'The candidate defended the merchant assistant.',
    citations: [
      {
        itemId: NOTE,
        label: "Interviewer's scorecard, 18 November 2026",
        quote: 'defended the merchant assistant',
        claim: false,
      },
    ],
  },
  recommendation: { action: 'advance', focus: null, citations: [facts] },
};
const member = (
  candidateId: string,
  name: string,
  summary: CardSummary,
  added: PackPage['members'][number]['added'] = null,
) => ({
  candidateId,
  name,
  backedScore: 68,
  upperBound: 84,
  added,
  summary,
  decision: null,
  facts: null,
  scorecards: [] as PackPage['members'][number]['scorecards'],
  early: [] as PackPage['members'][number]['early'],
  mayHire: false,
  findings: [] as PackPage['members'][number]['findings'],
  countsInterviews: false,
  now: null as PackPage['members'][number]['now'],
});
const page = (members: PackPage['members'], client: string | null = null): PackPage => ({
  jobId: JOB,
  packId: PACK,
  name: 'Round 2 shortlist',
  job: 'Senior AI Engineer',
  client,
  preparedAt: at,
  rubricVersion: 2,
  role: {
    successStatement: 'A bilingual assistant for merchants, live within six months.',
    competencies: [
      { name: 'LLM systems in production', weightPercent: 25 },
      { name: 'Retrieval and evaluation', weightPercent: 20 },
      { name: 'Python services', weightPercent: 15 },
      { name: 'Cost and reliability', weightPercent: 15 },
      { name: 'Product judgement', weightPercent: 15 },
      { name: 'Arabic and bilingual NLP', weightPercent: 10 },
    ],
    mustHaves: [
      { name: 'LLM systems in production', levelNeeded: 4 },
      { name: 'Retrieval and evaluation', levelNeeded: 3 },
    ],
  },
  members,
  hires: [],
  nextRound: { n: 2, name: null },
  others: 4,
  mayDecide: false,
  decided: null,
  note: null,
  mayPrepare: false,
});
const show = (pack: PackPage) =>
  render(
    <IntlProvider {...intl}>
      <DecisionPack view={{ status: 'ready', pack }} />
    </IntlProvider>,
  );

/** Opens a collapsed section by its toggle's name: "Why" is closed at first (AIV-P1-551). */
const expand = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const scored = (candidateId: string, name: string, backedScore: number, upperBound: number) => ({
  ...member(candidateId, name, { status: 'ready', summary: sara }),
  backedScore,
  upperBound,
});

describe('DecisionPack', () => {
  it('shows who added each member on the day in the workspace time zone, and no line on a member added before', () => {
    show(
      page([
        // 21:30 UTC is 25 Nov in Dubai.
        member(
          'p1',
          'Sara Al Qahtani',
          { status: 'preparing' },
          {
            by: 'Ayesha Perera',
            at: new Date('2026-11-24T21:30:00.000Z'),
          },
        ),
        member('p2', 'Arjun Menon', { status: 'preparing' }),
      ]),
    );
    expect(screen.getByText('Added by Ayesha Perera on 25 November 2026')).toBeTruthy();
    expect(screen.getAllByText(/^Added by/)).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Arjun Menon' })).toBeTruthy();
    // AIV-P1-116: the branded preview of this pack.
    expect(screen.getByRole('link', { name: 'Preview the client view' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/packs/${PACK}/preview`,
    );
  });

  it('AIV-P1-287: the card reads the current score beside the snapshot, its cause, and the Round 1 scorecard', () => {
    const youssef = {
      ...member('p1', 'Youssef Aziz', { status: 'preparing' }, { by: 'Ayesha Perera', at }),
      backedScore: 0,
      now: { backedScore: 31, cause: { kind: 'interview' as const, round: 1, roundName: null } },
      scorecards: [
        { interviewId: 'i1', round: 1, roundName: null, by: 'Ayesha Perera', recommendation: 'shortlist' as const },
        // A scorecard whose recommendation the reader may not see (not theirs, not an admin) shows none.
        { interviewId: 'i2', round: 1, roundName: null, by: 'Rami Panel', recommendation: null },
      ],
    };
    show(page([youssef]));
    const card = screen.getByRole('region', { name: 'Youssef Aziz' });
    // AIV-P1-551: the snapshot is labelled as such and stays; the current score is a second, labelled line.
    expect(within(card).getByText('Score when added to the pack, 17 November 2026')).toBeTruthy();
    expect(
      within(card).getByRole('img', { name: '0 of 100 backed by evidence · up to 84 if claims hold' }),
    ).toBeTruthy();
    expect(within(card).getByText('Current score: 31 of 100, up 31 since added')).toBeTruthy();
    expect(within(card).getByText('Changed by: Round 1 scorecard')).toBeTruthy();
    const results = within(card).getByRole('list', { name: 'Interview results' });
    expect(results.textContent).toBe(
      'Round 1 · 2 scorecards · Ayesha Perera · Recommendation: Recommend for the Round 2 shortlist · Rami Panel',
    );
    expect(within(results).getByRole('link', { name: 'Ayesha Perera' }).getAttribute('href')).toBe(
      '/app/interviews/i1',
    );
  });

  it('AIV-P1-287: "Advance" names the next round, or the next stage when the job has none', () => {
    show(page([member('p1', 'Youssef Aziz', { status: 'preparing' })]));
    expect(screen.getByRole('radio', { name: 'Advance to Round 2' })).toBeTruthy();
    cleanup();
    show({ ...page([member('p1', 'Youssef Aziz', { status: 'preparing' })]), nextRound: null });
    expect(screen.getByRole('radio', { name: 'Advance to the next stage' })).toBeTruthy();
    expect(screen.getByText('No scorecard submitted yet')).toBeTruthy();
  });

  it('AIV-P1-774: a scorecard in before its time is said as such, never "No scorecard submitted yet"', () => {
    show(page([{ ...member('p1', 'Youssef Aziz', { status: 'preparing' }), early: [{ round: 1, roundName: null }] }]));
    expect(
      screen.getByText(
        'Round 1: scorecard submitted before the scheduled time. Any ratings that change the score counted when it was submitted. Any recommendation counts from the scheduled time.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('No scorecard submitted yet')).toBeNull();
  });

  it('AIV-P1-287: a scoring guide with no mandatory competency says so, and no success statement draws no empty line', () => {
    const base = page([]);
    show({ ...base, role: base.role && { ...base.role, successStatement: '', mustHaves: [] } });
    expect(screen.getByText('This job has no must-haves')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Must-haves' })).toBeNull();
  });

  it('Scenario: The role and its weights, under the collapsed "Scoring guide"', () => {
    show(page([]));
    const toggle = screen.getByRole('button', { name: 'Show the scoring guide' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('6 competencies · 2 must-haves')).toBeTruthy();
    expand('Show the scoring guide');
    expect(screen.getByRole('heading', { name: 'What the job needs' })).toBeTruthy();
    expect(screen.getByText('A bilingual assistant for merchants, live within six months.')).toBeTruthy();
    // AIV-P1-287 "What the job needs is filled": the must-haves with their levels needed.
    expect(
      within(screen.getByRole('list', { name: 'Must-haves' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'LLM systems in production · needs Advanced (4 of 5)',
      'Retrieval and evaluation · needs Proficient (3 of 5)',
    ]);
    expect(screen.getByRole('heading', { name: 'Competencies and weights' }).nextElementSibling?.textContent).toBe(
      'LLM systems in production 25% · Retrieval and evaluation 20% · Python services 15% · Cost and reliability 15% · Product judgement 15% · Arabic and bilingual NLP 10%',
    );
  });

  // SAFETY: mutation check: passed hrefFor={undefined} on the pack page -> this test failed (no links)
  // SAFETY: mutation check: Sources highlighted a claim's quote like cited evidence -> this test failed (a mark)
  it('Scenario: A candidate card cites its evidence: score and range, each section, each sentence linked to its item, a claim labelled', () => {
    show(page([member('p1', 'Sara Al Qahtani', { status: 'ready', summary: sara })]));
    const card = screen.getByRole('region', { name: 'Sara Al Qahtani' });
    expect(
      within(card).getByRole('img', { name: '68 of 100 backed by evidence · up to 84 if claims hold' }),
    ).toBeTruthy();
    expand('Show why for Sara Al Qahtani');
    expect(within(card).getByRole('list', { name: 'Strengths shown by evidence' }).textContent).toContain(
      'Checked evidence on the heaviest competencies; 412 of 460 commits in her eval harness.',
    );
    expect(within(card).getByRole('list', { name: 'Outstanding risks' }).textContent).toContain(
      'Cost reduction and Arabic work are claims with nothing to inspect.',
    );
    expect(within(card).getByRole('list', { name: 'Round 1 finding' }).textContent).toContain(
      'The candidate defended the merchant assistant.',
    );
    const profile = `/app/candidates/p1?job=${JOB}`;
    expect(
      ['Source: llm-eval-harness', 'Source: CV', "Source: Interviewer's scorecard, 18 November 2026"].map((name) =>
        within(card).getByRole('link', { name }).getAttribute('href'),
      ),
    ).toEqual([`${profile}#evidence-${REPO}`, `${profile}#evidence-${CV}`, `${profile}#evidence-${NOTE}`]);
    expect(within(card).getByText('authored 412 of 460 commits').closest('mark')).toBeTruthy();
    // A quote of her CV is her own word: labelled a claim, never highlighted as cited evidence (AGENTS.md 1.6).
    const claim = within(card).getByText('cut the cost per request by 38%');
    expect(claim.closest('mark')).toBeNull();
    expect(claim.parentElement?.textContent).toContain('Claim, not yet shown in work');
    // The recommendation rests on the snapshot's facts, which open the profile.
    expect(within(card).getByRole('link', { name: 'Source: the assessment' }).getAttribute('href')).toBe(profile);
  });

  // AIV-P1-165 section 13 "Sources link to the evidence".
  it('Scenario: Sources link to the evidence: one cited excerpt per section with numbered sources, and no empty Round 1 finding', () => {
    const second = { itemId: NOTE, label: 'Design review notes', quote: 'reviewed the retrieval design', claim: false };
    const strengths = [
      ...sara.strengths,
      { text: 'Her retrieval design was reviewed by a second engineer.', citations: [second] },
      { text: 'She kept the harness in use for a year.', citations: sara.strengths[0]?.citations ?? [] },
    ];
    show(page([member('p1', 'Sara Al Qahtani', { status: 'ready', summary: { ...sara, strengths, round1: null } })]));
    expand('Show why for Sara Al Qahtani');
    const card = screen.getByRole('region', { name: 'Sara Al Qahtani' });
    const list = within(card).getByRole('list', { name: 'Strengths shown by evidence' });
    // Each sentence names its source by number; the same source keeps its number.
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Checked evidence on the heaviest competencies; 412 of 460 commits in her eval harness. [1]',
      'Her retrieval design was reviewed by a second engineer. [2]',
      'She kept the harness in use for a year. [1]',
    ]);
    // One excerpt for the section, not one under every sentence.
    const section = list.parentElement as HTMLElement;
    expect(section.querySelectorAll('mark')).toHaveLength(1);
    expect(within(section).queryByText('reviewed the retrieval design')).toBeNull();
    expect(
      within(within(section).getByRole('list', { name: 'Sources' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['[1]Source: llm-eval-harness', '[2]Source: Design review notes']);
    // A claim's source carries the claim tag in the numbered list too (AGENTS.md 1.6).
    const risks = within(card).getByRole('list', { name: 'Outstanding risks' }).parentElement as HTMLElement;
    expect(within(risks).getByRole('list', { name: 'Sources' }).textContent).toContain('Claim, not yet shown in work');
    expect(within(card).queryByText('Round 1 finding')).toBeNull();
    expect(card.textContent).not.toContain('None stated in this summary.');
  });

  // AIV-P1-165 section 13 "Ordered, summarised and the recruiter's": the page shows members in the order it is given
  // (loadPack orders them by evidence score).
  // SAFETY: mutation check: the `source.claim` line removed from TopSummary -> this test failed (a CV-cited risk read as backed)
  it("Scenario: Ordered, summarised and the recruiter's: the top summary lists each person with scores, one cited strength and one risk, and what separates them", () => {
    // AIV-P1-551: the top summary left the recruiter's page (the list says the same); the hiring owner's preview keeps it.
    render(
      <IntlProvider {...intl}>
        <TopSummary
          members={[
            scored('p1', 'Daniel Novak', 55, 78),
            scored('p2', 'Priya Nair', 49, 77),
            scored('p3', 'Maria Santos', 31, 69),
            { ...scored('p4', 'Rami Panel', 31, 40), summary: { status: 'preparing' } },
          ]}
        />
      </IntlProvider>,
    );
    const top = screen.getByRole('region', { name: 'Summary' });
    const rows = within(top)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(rows).toEqual([
      'Daniel Novak · 55 of 100 backed by evidence · up to 78 if claims holdHighest score in this pack.Strength: Checked evidence on the heaviest competencies; 412 of 460 commits in her eval harness. · Source: llm-eval-harnessRisk: Cost reduction and Arabic work are claims with nothing to inspect. · Source: CV · Claim, not yet shown in work',
      expect.stringContaining(
        'Priya Nair · 49 of 100 backed by evidence · up to 77 if claims hold6 points below Daniel Novak.',
      ),
      expect.stringContaining(
        'Maria Santos · 31 of 100 backed by evidence · up to 69 if claims hold18 points below Priya Nair.',
      ),
      'Rami Panel · 31 of 100 backed by evidence · up to 40 if claims holdLevel with Maria Santos. Listed in the order they joined the pack.Preparing summary',
    ]);
    // The summary links nowhere: each card's sources carry the links.
    expect(within(top).queryAllByRole('link')).toEqual([]);
  });

  // AIV-P1-165 section 13 "Agency packs name the client" and "Neutral copy for an in-house team".
  it('Scenario: Agency packs name the client; an in-house pack has no client wording', () => {
    show(page([member('p1', 'Sara Al Qahtani', { status: 'ready', summary: sara })], 'Falcon Pay'));
    expect(screen.getByText('Prepared for Falcon Pay')).toBeTruthy();
    cleanup();
    const { container } = show(page([member('p1', 'Sara Al Qahtani', { status: 'ready', summary: sara })]));
    expect(screen.queryByText(/^Prepared for/)).toBeNull();
    // "Preview the client view" names the shared view, not an agency client.
    expect(container.textContent?.replace('Preview the client view', '')).not.toMatch(/client/i);
  });

  // AIV-P1-515: the assistant strip opens Ask Credalent with its question; it asks, it decides nothing.
  it('the assistant strip asks Ask Credalent its question, and is drawn only for a member who may ask', () => {
    const onAsk = vi.fn();
    render(
      <IntlProvider {...intl}>
        <DecisionPack
          view={{
            status: 'ready',
            pack: page([member('p1', 'Sara Al Qahtani', { status: 'preparing' })], 'Falcon Pay'),
          }}
          onAsk={onAsk}
        />
      </IntlProvider>,
    );
    screen.getByRole('button', { name: 'Draft the note to the client' }).click();
    expect(onAsk).toHaveBeenCalledExactlyOnceWith('Draft the note to the client');
  });

  // AIV-P1-551: the overview's "N of M decided" counts recorded decisions only; a choice not yet recorded is nobody's.
  // SAFETY: mutation check: counted every member in PackHeader's `decided` -> this test failed (2 of 2 decided)
  it('the overview counts recorded decisions, never a choice not yet recorded', () => {
    const chosen = { choices: { p1: 'advance' }, ownerChose: {}, missing: [], reasons: {}, unreasoned: [] } as const;
    const record = {
      ...chosen,
      onChoose: () => undefined,
      onRecord: () => undefined,
      previewing: false,
      onReasonChange: () => undefined,
      starting: '',
      onStartingChange: () => undefined,
      onCopy: () => undefined,
      focusReason: null,
      error: null,
      recordedAt: null,
      onConfirm: async () => true,
      onCancel: () => undefined,
    };
    const members = [
      member('p1', 'Sara Al Qahtani', { status: 'preparing' }),
      member('p2', 'Arjun Menon', { status: 'preparing' }),
    ];
    render(
      <IntlProvider {...intl}>
        <DecisionPack view={{ status: 'ready', pack: page(members) }} record={record} />
      </IntlProvider>,
    );
    expect(screen.getByText('2 candidates')).toBeTruthy();
    expect(screen.getByText('0 of 2 decided')).toBeTruthy();
    expect(screen.getByText('Not decided yet')).toBeTruthy();
    cleanup();
    show(
      page([
        { ...member('p1', 'Sara Al Qahtani', { status: 'preparing' }), decision: 'advance' as const },
        { ...member('p2', 'Arjun Menon', { status: 'preparing' }), decision: 'hold' as const },
      ]),
    );
    expect(screen.getByText('2 of 2 decided')).toBeTruthy();
  });

  // SAFETY: mutation check: set hasFocus to 'no' in SummaryText -> this test failed (no focus)
  // AIV-P2-012 adds the hiring owner's choices: offered, read-only here (no controller), and none pre-selected.
  // AIV-P1-471: an AI suggestion is never labelled the recruiter's own recommendation (AGENTS.md 1.5).
  it("Scenario: The AI summary is labelled as Credalent's suggestion, and no decision option is pre-selected", () => {
    const huda = { ...sara, recommendation: { ...sara.recommendation, focus: 'Cost and reliability' } };
    show(page([member('p3', 'Huda Al Mansoori', { status: 'ready', summary: huda })]));
    expand('Show why for Huda Al Mansoori');
    const card = screen.getByRole('region', { name: 'Huda Al Mansoori' });
    expect(within(card).getByText('Credalent suggests').parentElement?.textContent).toBe(
      'Credalent suggests advance, and look into Cost and reliability next [1]',
    );
    expect(within(card).getByText('Prepared with Credalent · A person decides.')).toBeTruthy();
    expect(card.textContent).not.toContain('Your recommendation');
    expect(
      within(card)
        .getAllByRole('radio')
        .map((r) => (r as HTMLInputElement).checked),
    ).toEqual([false, false, false]);
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(
      document.querySelectorAll('[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]'),
    ).toHaveLength(0);
    // AIV-P1-515: only disclosure toggles (the phone's actions menu, "Why", the scoring guide); no decision button, and
    // no assistant strip for a member who may not ask.
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Pack actions',
      'Show why for Huda Al Mansoori',
      'Show the scoring guide',
    ]);
  });

  it('Scenario: Generated text without a valid citation is not shown: "Summary unavailable" with the raw strengths list', () => {
    show(
      page([
        member('p2', 'Arjun Menon', {
          status: 'unavailable',
          strengths: [{ competencyId: 'c1', name: 'Python services', proven: 5, claimed: 5, needed: 3 }],
          risks: [{ competencyId: 'c2', name: 'Cost and reliability', proven: 2, claimed: 2, needed: 3 }],
        }),
      ]),
    );
    expand('Show why for Arjun Menon');
    const card = screen.getByRole('region', { name: 'Arjun Menon' });
    expect(within(card).getByText('Summary unavailable')).toBeTruthy();
    expect(within(card).getByRole('list', { name: 'Strengths shown by evidence' }).textContent).toContain(
      'Python services',
    );
    expect(card.textContent).not.toContain('Cost and reliability');
    expect(within(card).queryByText('Credalent suggests')).toBeNull();
  });

  it("Scenario: The AI summary sits beside the interviewer's view, both visible when they differ (AIV-P1-471)", () => {
    const hold = { ...sara, recommendation: { ...sara.recommendation, action: 'hold' as const } };
    const fatima = {
      ...member('p4', 'Fatima Al Hammadi', { status: 'ready', summary: hold }),
      scorecards: [
        { interviewId: 'i1', round: 1, roundName: null, by: 'Ayesha Perera', recommendation: 'shortlist' as const },
        { interviewId: 'i2', round: 1, roundName: null, by: 'Rami Panel', recommendation: null },
      ],
    };
    show(page([fatima]));
    const card = screen.getByRole('region', { name: 'Fatima Al Hammadi' });
    expect(within(card).getByText('Credalent suggests').parentElement?.textContent).toContain('hold');
    // One line per scorecard whose recommendation the reader may see.
    expect(
      within(card)
        .getAllByText(/ interviewer: /)
        .map((p) => p.textContent),
    ).toEqual(['Round 1 interviewer: Recommend for the Round 2 shortlist']);
    expect(card.textContent).not.toContain('Your recommendation');
  });

  // AIV-P1-499. SAFETY: mutation check: showed every null-item source as "Assessment" -> this test failed (one source)
  it("Scenario: The suggestion's sources list the assessment and the interviewer's recommendation apart", () => {
    const recommendation = {
      itemId: null,
      label: 'Round 1 interviewer recommendation',
      quote: 'Round 2 shortlist',
      claim: false,
    };
    const cited = { ...sara, recommendation: { ...sara.recommendation, citations: [facts, recommendation] } };
    show(page([member('p1', 'Sara Al Qahtani', { status: 'ready', summary: cited })]));
    expand('Show why for Sara Al Qahtani');
    const card = screen.getByRole('region', { name: 'Sara Al Qahtani' });
    const lists = within(card).getAllByRole('list', { name: 'Sources' });
    const texts = lists.map((l) =>
      within(l)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    );
    expect(texts).toContainEqual(['[1]Source: the assessment', '[2]Source: Round 1 interviewer recommendation']);
    // A person's view is not labelled a claim.
    expect(texts.flat().filter((t) => t?.includes('interviewer recommendation'))).toEqual([
      '[2]Source: Round 1 interviewer recommendation',
    ]);
  });

  it('Scenario: Loading and empty: "Preparing summary" with the scores shown; The empty pack teaches the next step', () => {
    show(page([member('p1', 'Sara Al Qahtani', { status: 'preparing' })]));
    expand('Show why for Sara Al Qahtani');
    const card = screen.getByRole('region', { name: 'Sara Al Qahtani' });
    expect(within(card).getByRole('status').textContent).toBe('Preparing summary');
    expect(
      within(card).getByRole('img', { name: '68 of 100 backed by evidence · up to 84 if claims hold' }),
    ).toBeTruthy();
    cleanup();
    show(page([]));
    expect(screen.getByText('No candidates in this pack yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to ranking' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/candidates`,
    );
    // One way to the ranking, and no summary of nobody.
    expect(screen.queryByRole('link', { name: 'Back to ranking' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Candidates' })).toBeNull();
  });

  it('the footer: how many others stay in the ranking', () => {
    show(page([]));
    expect(screen.getByText('4 other candidates stay in the ranking and can be added to a later pack.')).toBeTruthy();
  });
});

// AIV-P1-047: a pack of 2 to 10 candidates opens as a comparison.
const packOf = (count: number) =>
  page(Array.from({ length: count }, (_, i) => member(`p${i + 1}`, `Candidate ${i + 1}`, { status: 'preparing' })));

describe('DecisionPack: Open comparison', () => {
  it("links to the comparison of its members, in the pack's order", () => {
    show(packOf(3));
    expect(screen.getByRole('link', { name: 'Open comparison' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/compare?ids=p1,p2,p3`,
    );
  });

  it.each([1, 11])('has no comparison for a pack of %i: one comparison holds 2 to 10', (count) => {
    show(packOf(count));
    expect(screen.queryByRole('link', { name: 'Open comparison' })).toBeNull();
  });

  // AIV-P1-174 Scenario Outline "Only the job's recruiters and admins may write": the page offers the forms only to them.
  it('shows "Note for the hiring owner" and "Add what you know" only when the reader may prepare the pack', () => {
    const note: NoteView = {
      note: '',
      onNoteChange: () => {},
      onSave: () => {},
      pending: false,
      error: null,
      saved: false,
    };
    const factsView: FactsView = {
      openFor: null,
      onOpenChange: () => {},
      form: factsForm(null),
      onFieldChange: () => {},
      errors: {},
      failed: false,
      pending: false,
      onSave: () => {},
    };
    const members = [member(id(30), 'Sara Al Qahtani', { status: 'preparing' })];
    const withForms = (pack: PackPage) =>
      render(
        <IntlProvider {...intl}>
          <DecisionPack view={{ status: 'ready', pack }} note={note} facts={factsView} />
        </IntlProvider>,
      );
    withForms({ ...page(members), mayPrepare: false });
    expect(screen.queryByLabelText('Note for the hiring owner')).toBeNull();
    expect(screen.queryByRole('button', { name: /what you know/ })).toBeNull();
    cleanup();
    withForms({ ...page(members), mayPrepare: true });
    expand('Show why for Sara Al Qahtani');
    expect(screen.getByLabelText('Note for the hiring owner')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add what you know about Sara Al Qahtani' })).toBeTruthy();
  });
});

// AIV-P1-551: the compact overview, the note's live preview, "Links and access", and who sees what.
const branding = { name: 'Meridian Talent', logoSrc: null, accent: 'teal' as const, brandColor: null, onBrand: null };
const noteOf = (text: string): NoteView => ({
  note: text,
  onNoteChange: () => {},
  onSave: () => {},
  pending: false,
  error: null,
  saved: false,
});
const three = () => [
  { ...member('p1', 'Sara Al Qahtani', { status: 'preparing' }), decision: 'advance' as const },
  member('p2', 'Arjun Menon', { status: 'preparing' }),
  member('p3', 'Huda Al Mansoori', { status: 'preparing' }),
];
const withBrand = (pack: PackPage) =>
  render(
    <IntlProvider {...intl}>
      <DecisionPack view={{ status: 'ready', pack }} branding={branding} />
    </IntlProvider>,
  );
const withNote = (view: NoteView) =>
  render(
    <IntlProvider {...intl}>
      <DecisionPack view={{ status: 'ready', pack: { ...page(three()), mayPrepare: true } }} note={view} />
    </IntlProvider>,
  );

describe('DecisionPack: overview, note, links and access', () => {
  it('a pack already named for its job says it once in the heading', () => {
    show({ ...page(three()), name: 'Round 2 shortlist: Senior AI Engineer', job: 'Senior AI Engineer' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Round 2 shortlist: Senior AI Engineer');
  });

  it('the overview reads the pack: job and client, prepared date and scoring guide version, candidates, progress and status', () => {
    show(page(three(), 'Falcon Pay'));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Round 2 shortlist: Senior AI Engineer');
    expect(screen.getByText('Decision pack · prepared 17 November 2026 · scoring guide version 2')).toBeTruthy();
    expect(screen.getByText('Prepared for Falcon Pay')).toBeTruthy();
    expect(screen.getByText('3 candidates')).toBeTruthy();
    expect(screen.getByText('1 of 3 decided')).toBeTruthy();
    expect(screen.getByText('Not decided yet')).toBeTruthy();
    cleanup();
    show({ ...page(three()), decided: { by: 'Ayesha Perera', at } });
    expect(screen.getByText('Decided 17 November 2026')).toBeTruthy();
  });

  it("the branding chip shows the workspace's tile and name, linking to Settings for an admin only", () => {
    withBrand({ ...page(three()), mayBrand: true });
    const link = screen.getByRole('link', { name: /Meridian Talent branding/ });
    expect(link.getAttribute('href')).toBe('/app/settings#branding');
    expect(within(link).getByRole('img', { name: 'Meridian Talent logo' }).textContent).toBe('MT');
    cleanup();
    withBrand(page(three()));
    expect(screen.queryByRole('link', { name: /branding in Settings/ })).toBeNull();
    expect(screen.getByRole('img', { name: 'Meridian Talent logo' })).toBeTruthy();
  });

  it('the note reads as the hiring owner will see it, as it is typed, with its editor behind "Edit note"', () => {
    withNote(noteOf('Huda needs a Sunday slot.'));
    expect(screen.getByText('How the hiring owner reads your note')).toBeTruthy();
    expect(screen.getByText('Huda needs a Sunday slot.', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit note' }).getAttribute('aria-expanded')).toBe('false');
    expand('Edit note');
    expect(screen.getByRole('textbox', { name: 'Note for the hiring owner' })).toHaveProperty(
      'value',
      'Huda needs a Sunday slot.',
    );
    cleanup();
    withNote(noteOf('  '));
    expect(screen.getByText('No note yet.')).toBeTruthy();
  });

  it('a hiring owner sees what they saw before: no note, no "what you know", no share, choices read-only', () => {
    show(page(three()));
    expect(screen.queryByText(/reads your note/)).toBeNull();
    expect(screen.queryByRole('button', { name: /what you know/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Share pack' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show links and access' })).toBeNull();
    expect(screen.getAllByRole('radio').every((r) => r.matches(':disabled'))).toBe(true);
    expect(screen.getByRole('link', { name: 'Preview the client view' })).toBeTruthy();
  });
});

const shareView = (onRevoke: ShareView['onRevoke']): ShareView => ({
  open: false,
  onOpenChange: () => {},
  recipients: [],
  onRecipientChange: () => {},
  onAdd: null,
  onRemove: () => {},
  errors: [],
  rawData: false,
  reason: '',
  onReasonChange: () => {},
  onConfirm: async () => true,
  sentTo: null,
  linked: null,
  onDismissLinked: () => {},
  revoking: null,
  revokeFailed: false,
  onRevoke,
});
const clientLink = (
  n: number,
  state: 'active' | 'expired' | 'revoked',
  expiresAt: string,
  revokedAt: Date | null = null,
) => ({
  id: id(40 + n),
  clientName: `Client ${n}`,
  clientEmail: `client${n}@example.com`,
  sharedAt: at,
  expiresAt: new Date(expiresAt),
  revokedAt,
  lastOpenedAt: null,
  respondedAt: null,
  state,
  responses: [],
});
const clientLinks: ClientLinks = {
  links: [
    clientLink(1, 'active', '2026-12-30T08:00:00.000Z'),
    clientLink(2, 'active', '2026-12-20T08:00:00.000Z'),
    clientLink(3, 'revoked', '2026-12-25T08:00:00.000Z', new Date('2026-11-20T08:00:00.000Z')),
  ],
  results: [],
  days: 14,
  expiresAt: new Date('2026-12-31T08:00:00.000Z'),
  outbound: true,
  sender: 'Ayesha Perera',
  workspace: 'Meridian Talent',
  hiringOwner: null,
};

describe('Links and access', () => {
  // SAFETY: mutation check: rendered the panel open by default (defaultOpen) -> this test failed (aria-expanded true)
  it('is collapsed at first, its badge the active links and the soonest expiry, and holds the link history', () => {
    const onRevoke = vi.fn();
    render(
      <IntlProvider {...intl}>
        <LinksAndAccess view={shareView(onRevoke)} links={clientLinks} />
      </IntlProvider>,
    );
    const toggle = screen.getByRole('button', { name: 'Show links and access' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('2 active links · next expiry 20 December 2026')).toBeTruthy();
    // Hidden, not removed: the history and "Revoke link" are inside the closed panel.
    expect(screen.queryByRole('button', { name: 'Revoke link for Client 1' })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Revoke link for Client 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revoke link for Client 2' })).toBeTruthy();
    // A revoked link reads its revocation and offers nothing to revoke again.
    expect(screen.getByText(/^Revoked 20 November 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revoke link for Client 3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke link for Client 2' }));
    expect(onRevoke).toHaveBeenCalledExactlyOnceWith(id(42));
  });
});

const record = (over: Partial<RecordView> = {}): RecordView => ({
  choices: {},
  ownerChose: {},
  onChoose: () => {},
  missing: [],
  onRecord: () => {},
  previewing: false,
  reasons: {},
  onReasonChange: () => {},
  starting: '',
  onStartingChange: () => {},
  onCopy: () => {},
  unreasoned: [],
  focusReason: null,
  error: null,
  recordedAt: null,
  onConfirm: async () => true,
  onCancel: () => {},
  ...over,
});

const draw = (pack: PackPage, more: Partial<ComponentProps<typeof DecisionPack>> = {}) =>
  render(
    <IntlProvider {...intl}>
      <DecisionPack view={{ status: 'ready', pack }} {...more} />
    </IntlProvider>,
  );

const choicesOf = (name: string) =>
  within(screen.getByRole('radiogroup', { name: `Your decision for ${name}` }))
    .getAllByRole('radio')
    .map((r) => r.closest('label')?.textContent ?? r.getAttribute('aria-label'));

// AIV-P1-785: the hire straight from Round 2 (F136), the sent link (F147) and who gets it (F143).
describe('Record a hire directly, and say where a link went', () => {
  const huda = { ...scored(id(50), 'Huda Al Mansoori', 80, 90), mayHire: true };
  const omar = scored(id(51), 'Omar Farouk', 60, 70);

  it('Hire stands beside the three choices after Round 2 only, and its preview says no email is prepared', () => {
    const pack = { ...page([huda, omar]), mayDecide: true, nextRound: { n: 3, name: null } };
    const choices = { [id(50)]: 'hire' as const, [id(51)]: 'hold' as const };
    draw(pack, { record: record({ choices }) });
    expect(choicesOf('Huda Al Mansoori')).toEqual(['Advance to Round 3', 'Hire', 'Hold', 'Do not advance']);
    expect(choicesOf('Omar Farouk')).toEqual(['Advance to Round 3', 'Hold', 'Do not advance']);
    cleanup();
    draw(pack, { record: record({ previewing: true, choices }) });
    expect(screen.getByText(/^Hire\. .*No email is prepared, so tell them yourself\.$/)).toBeTruthy();
  });

  // AIV-P1-799 (R32). mutation check: drew the line only before the decision, as it was -> this test failed
  it('keeps what the hiring owner chose beside the recorded decision', () => {
    const decided = { ...page([{ ...huda, decision: 'hold' as const }]), mayDecide: true };
    draw(decided, { record: record({ ownerChose: { [id(50)]: 'interview' } }) });
    expect(screen.getByText(/^Hiring owner chose: /)).toBeTruthy();
  });

  it('the basis is the snapshot’s: an interview after they joined is not in the score it describes', () => {
    const findings = [{ competency: 'Cost control', rating: 'clearly_shown' as const, round: 1, roundName: null }];
    draw(page([{ ...omar, findings }]));
    expect(screen.getByText(/^Scores are counted from inspected work, as they were/)).toBeTruthy();
    cleanup();
    draw(page([{ ...omar, findings, countsInterviews: true }]));
    expect(screen.getByText(/^Scores are counted from inspected work and what interviewers saw, as they/)).toBeTruthy();
  });

  // AIV-P1-787, F146: nothing to copy a reason to with one person.
  it('the preview for one person asks for their reason only, with no starting reason for everyone', () => {
    const one = { ...page([omar]), mayDecide: true };
    draw(one, { record: record({ previewing: true, choices: { [id(51)]: 'hold' } }) });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Reason for Omar Farouk' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Copy to each reason' })).toBeNull();
  });

  it('a hired person leaves no decision email to send, and no next round to schedule', () => {
    const pack = {
      ...page([{ ...huda, mayHire: false, decision: 'hire' as const }]),
      mayDecide: true,
      nextRound: { n: 3, name: null },
      decided: { by: 'Ayesha Perera', at },
      hires: [{ candidateId: id(50), by: 'Ayesha Perera', at }],
    };
    draw(pack, { record: record() });
    expect(screen.queryByText(/decision email/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Schedule Round 3 interviews' })).toBeNull();
    expect(screen.getByText(/^Huda Al Mansoori: hired\./)).toBeTruthy();
  });

  it('says the link is on its way and to which address; with none typed, nobody gets one', () => {
    const results = { recipients: [], errors: [], preview: { status: 'loading' } } as unknown as ResultsView;
    const links = {
      links: [],
      results: [],
      days: 14,
      expiresAt: at,
      outbound: true,
      sender: '',
      workspace: '',
      hiringOwner: null,
    };
    const shown = { ...shareView(() => {}), sentTo: ['huda.client@example.com'] };
    draw(page([omar]), { share: { view: shown, links, results } });
    expect(screen.getByText('The link is on its way to huda.client@example.com.')).toBeTruthy();
    cleanup();
    const row = { key: 0, name: 'Huda', email: '', owner: false };
    draw(page([omar]), {
      share: { view: { ...shareView(() => {}), open: true, recipients: [row] }, links, results },
    });
    expect(screen.getByText('Nobody gets a link until you enter an email address.')).toBeTruthy();
  });
});
