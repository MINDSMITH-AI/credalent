// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, listedOptions } from '@credalent/ui/testing';
import { useEffect, useReducer } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AskAssistantProvider } from '@/features/assistant';
import { REASSESS_WAIT_MS } from '@/features/evidence-profile/domain/cvStatus.ts';
import { RankingTable, type RankingTableView } from '@/features/ranking/components/RankingTable.tsx';
import type { RowDuplicates } from '@/features/ranking/domain/duplicates.ts';
import type { CandidateRow } from '@/features/ranking/domain/ranking.ts';
import type { BulkActionId } from '@/features/ranking/domain/selection.ts';
import { forgetSearches } from '@/features/ranking/hooks/useRankingController.ts';
import { Ranking } from './Ranking.tsx';

// AIV-P1-034: the ranked table with its controller, as the page renders it. Synthetic cast only (docs/00-product/personas.md).
// The merge and undo server actions (AIV-P1-018) are faked: these tests check what is shown and sent.

/** The workspace’s follow-up policy (AIV-P1-107): the default, after 2 days, at most twice. */
const POLICY = { afterDays: 2, maxCount: 2 };
const fake = vi.hoisted(() => ({
  merge: vi.fn(),
  choose: vi.fn(),
  pack: vi.fn(),
  openRequest: vi.fn(),
  sendRequests: vi.fn(),
  undo: vi.fn(),
  refresh: vi.fn(),
  retry: vi.fn(),
  push: vi.fn(),
  urlListeners: new Set<() => void>(),
}));
// As Next does, useSearchParams follows window.history.replaceState, where the selection is mirrored (AIV-P1-036).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: fake.refresh, push: fake.push }),
  useSearchParams: () => {
    const [, changed] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      fake.urlListeners.add(changed);
      return () => void fake.urlListeners.delete(changed);
    }, []);
    return new URLSearchParams(window.location.search);
  },
}));
const replaceState = window.history.replaceState.bind(window.history);
window.history.replaceState = (...args) => {
  replaceState(...args);
  act(() => fake.urlListeners.forEach((listener) => listener()));
};
vi.mock('@/features/ranking/services/mergeDuplicates.ts', () => ({ mergeDuplicate: fake.merge, undoMerge: fake.undo }));
vi.mock('@/features/ranking/services/chooseForInterview.ts', () => ({ chooseForInterview: fake.choose }));
vi.mock('@/features/ranking/services/addToDecisionPack.ts', () => ({ addToDecisionPack: fake.pack }));
vi.mock('@/features/evidence-profile/services/retryCv.ts', () => ({ retryCv: fake.retry }));
vi.mock('@/features/evidence-requests/services/evidenceRequest.ts', () => ({
  openEvidenceRequest: fake.openRequest,
  sendEvidenceRequests: fake.sendRequests,
  saveEvidenceRequestMessage: vi.fn(),
  reissueEvidenceRequestLink: vi.fn(),
}));
afterEach(() => {
  cleanup();
  forgetSearches();
  vi.clearAllMocks();
  replaceState(null, '', '/');
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
  // jsdom lays nothing out, so it has no scrollIntoView; the previews call it when they open (AIV-P1-165).
  Element.prototype.scrollIntoView = vi.fn();
});

const JOB = '0190d4a2-0000-7000-9000-000000001031';
// 22:30 UTC is 15 Nov in Dubai: the workspace time zone decides the day.
const assessedAt = new Date('2026-11-14T22:30:00.000Z');
const measured = new Date('2026-12-04T12:00:00.000Z');
const scoredRow = (n: number, name: string, backed: number, upTo: number, missing: string[]): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name,
  stage: 'new',
  score: {
    rank: n,
    backedScore: backed,
    upperBound: upTo,
    verifiedScore: null,
    skills: [],
    meetsNeed: 4,
    competencyCount: 6,
    confidence: n === 1 ? 'High' : 'Low',
    missing,
    investigate: missing,
    // As assessment bands a claims-only row (AIV-P1-244): 10 points wide on a rubric of 6.
    band:
      backed === 0
        ? { from: Math.floor(upTo / 10) * 10, to: Math.floor(upTo / 10) * 10 + 9, width: 10, measured }
        : null,
    assessedAt,
  },
});
const nine = [
  scoredRow(1, 'Sara Al Qahtani', 68, 84, ['Product judgement']),
  scoredRow(2, 'Arjun Menon', 64, 76, ['Retrieval and evaluation']),
  scoredRow(3, 'Huda Al Mansoori', 61, 82, ['Retrieval and evaluation']),
  ...['Daniel Novak', 'Priya Nair', 'Omar Al Suwaidi', 'Maria Santos', 'Youssef Aziz'].map((name, i) =>
    scoredRow(i + 4, name, 50 - i * 5, 60, []),
  ),
  { id: 'a9', personId: 'p9', name: 'Huda Rahman', stage: 'new', score: null } satisfies CandidateRow,
];

// AIV-P1-165 §7: six CVs added, one assessed; each other row says where its CV is.
const SOURCE = '0190d4a2-0000-7000-8000-0000000000c3';
const unscored = (n: number, cv: NonNullable<CandidateRow['cv']>, fileName?: string): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name: 'Unnamed applicant',
  stage: 'new',
  score: null,
  cv,
  ...(fileName && { fileName }),
});
const six = [
  scoredRow(1, 'Sara Al Qahtani', 68, 84, []),
  unscored(2, { state: 'reading', retry: null }, 'cv-a.pdf'),
  unscored(3, { state: 'unreadable', retry: null }, 'cv-b.pdf'),
  unscored(4, { state: 'failed', retry: { kind: 'cv', sourceId: SOURCE, jobId: JOB } }, 'cv-c.pdf'),
  unscored(5, { state: 'waiting', retry: null }, 'cv-d.pdf'),
  unscored(6, { state: 'assessing', retry: null }, 'cv-f.pdf'),
];

const rankingPage = (rows: CandidateRow[]) => (
  <IntlProvider {...intl}>
    <Ranking canSendEvidence followUpPolicy={POLICY} jobId={JOB} awaitingRubric={false} rows={rows} bulkActions={[]} />
  </IntlProvider>
);

const showRanking = (rows: CandidateRow[], awaitingRubric = false, bulkActions: BulkActionId[] = []) =>
  render(
    <IntlProvider {...intl}>
      <Ranking
        canSendEvidence
        followUpPolicy={POLICY}
        jobId={JOB}
        awaitingRubric={awaitingRubric}
        rows={rows}
        bulkActions={bulkActions}
      />
    </IntlProvider>,
  );
const show = (view: RankingTableView) =>
  render(
    <IntlProvider {...intl}>
      <RankingTable view={view} />
    </IntlProvider>,
  );
const table = () => screen.getByRole('table', { name: 'Ranked candidates' });
// AIV-P1-322: the applicants not assessed yet, named under the table.
// The row's "More actions" menu (first item the next step, AIV-P1-685); its arrow opens the details (AIV-P1-692).
const openMenu = (name: string) =>
  userEvent.click(within(table()).getByRole('button', { name: `More actions for ${name}` }));
const showDetails = (name: string) =>
  userEvent.click(within(table()).getByRole('button', { name: `Details for ${name}` }));
const notAssessed = () =>
  screen.getByRole('table', { name: 'Not assessed yet' }).querySelector('tbody') as HTMLTableSectionElement;
// A not-assessed row's status cell (AIV-P1-694: its own table): the name, where the CV is, then the actions.
const statusOf = (row: HTMLElement) => (row as HTMLTableRowElement).cells[1];
const NO_BACKING =
  'An unverified CV claim counts zero toward the score backed by evidence, so nobody leads yet, and a larger claim does not mean a stronger candidate. Request evidence to tell them apart.';
// A claims-only band’s header row (AIV-P1-244) has no cells: it is not a candidate’s row.
const bodyRows = () =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .filter((row) => within(row).queryAllByRole('cell').length > 0);

describe('Scenario: The ranking for Senior AI Engineer', () => {
  // AIV-P1-263: Simple mode’s table opens on score, verified and suggestion; the claim range stays in words.
  // AIV-P1-328: one notation, "68 of 100" with "up to 84 if claims hold"; AIV-P1-332: a real next step and a row menu.
  it('row 1 shows rank, name, stage, "68 of 100" with "up to 84 if claims hold", verified, suggestion and next step; the Columns menu adds the rest', async () => {
    showRanking(nine);
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['#', 'Candidate', 'Score', 'At the needed level', 'Main evidence gap', 'Stage', 'Actions']);
    expect(bodyRows()[0]?.textContent).toBe('1SQSara Al Qahtani68 of 100up to 84 if claims hold4 of 6NoneNew');
    // AIV-P1-165 §9: the other columns are one click away, in the Columns menu.
    await userEvent.click(screen.getByText('Columns'));
    for (const name of [
      'Up to',
      'Second source',
      'Suggestion',
      'Weight on Strong evidence',
      'Missing critical evidence',
      'Last scored',
    ])
      await userEvent.click(screen.getByRole('checkbox', { name }));
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      '#',
      'Candidate',
      'Score',
      'Up toObserved',
      'At the needed level',
      'Main evidence gap',
      'Stage',
      'Second source',
      'Suggestion',
      'Weight on Strong evidence',
      'Missing critical evidence',
      'Last scored (Gulf time)',
      'Actions',
    ]);
    expect(bodyRows()[0]?.textContent).toBe(
      '1SQSara Al Qahtani68 of 100up to 84 if claims hold844 of 6NoneNew—Not yet availableNeeds evidence60% or more1 competencyProduct judgementSun 15 Nov',
    );
    // AIV-P1-043: the name opens the candidate’s profile for this job.
    expect(within(table()).getByRole('link', { name: 'Sara Al Qahtani' }).getAttribute('href')).toBe(
      `/app/candidates/p1?job=${JOB}`,
    );
    // The score’s accessible name is the full caption: backed, and up to if claims hold (AGENTS.md 1.6).
    const [first] = bodyRows();
    const score = within(first as HTMLElement).getAllByRole('cell')[2] as HTMLElement;
    expect(within(score).getByRole('img').getAttribute('aria-label')).toBe(
      '68 of 100 backed by evidence · up to 84 if claims hold',
    );
    // SAFETY: mutation check: put the Re-assess button back in ScoreCell -> this assertion failed (a button in the cell)
    // AIV-P1-332 "Re-assess lives in a row menu": the Score cell holds the score only, no button.
    expect(within(score).queryByRole('button')).toBeNull();
    expect(score.textContent).not.toMatch(/%|match|best/);
  });

  // AIV-P1-322 "Every assessed candidate is in the table" and "The unassessed person is named, not dropped".
  // SAFETY: mutation check: dropped the NotAssessed list from RankingTable -> this test failed (Huda Rahman not on the page)
  it('lists all 8 assessed, one number for each count, and names the one not assessed yet, with no link to the Inbox', async () => {
    showRanking(nine, false, ['compare']);
    // Ten a page: the eight assessed are on one.
    expect(bodyRows()).toHaveLength(8);
    expect(screen.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All 8' })).toBeTruthy();
    expect(within(table()).getByRole('checkbox', { name: 'Select all 8 shown' })).toBeTruthy();
    expect(screen.getByText('Showing 8 of 8')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /^1 not assessed yet/ })).toBeTruthy();
    // AIV-P1-496: "Run first pass" went to the Inbox, an unrelated page.
    expect(screen.queryByRole('link', { name: 'Run first pass' })).toBeNull();
    // One line says it, not one "Not yet available" in every column (AIV-P1-165 §9).
    expect(notAssessed().textContent).toBe('HRHuda RahmanNot yet scored—Not yet available');
    expect(within(table()).queryByText('Huda Rahman')).toBeNull();
    expect(within(table()).queryByText('Huda Rahman')).toBeNull();
  });

  it('AIV-P2-140: an archived person stays ranked, with an "Archived" badge', () => {
    showRanking([{ ...scoredRow(1, 'Sara Al Qahtani', 68, 84, []), archived: true }]);
    within(table()).getByRole('button', { name: 'Archived' });
  });

  it('a score with no open claims reads only its backed value', async () => {
    showRanking([scoredRow(1, 'Sara Al Qahtani', 72, 72, [])]);
    expect(within(table()).getByRole('img', { name: '72 of 100 backed by evidence' })).toBeTruthy();
    expect(bodyRows()[0]?.textContent).not.toContain('up to');
    await userEvent.click(screen.getByText('Columns'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Missing critical evidence' }));
    expect(bodyRows()[0]?.textContent).toContain('None');
  });
});

const withReason = (row: CandidateRow, claim: boolean): CandidateRow =>
  row.score
    ? {
        ...row,
        score: { ...row.score, reason: { competency: 'Evaluation design', itemId: 'item-7', level: 4, claim } },
      }
    : row;

// AIV-P1-256: one status line under the stage line, the shared StatusBadge (icon, words, colour).
const withGlance = (
  row: CandidateRow,
  glance: NonNullable<NonNullable<CandidateRow['score']>['glance']>,
): CandidateRow => (row.score ? { ...row, score: { ...row.score, glance } } : row);
const onPaper = { key: 'onPaper', meets: 0, count: 8, status: 'informational' } as const;

describe('AIV-P1-165 §9: reasons, one cell before scoring, shortcuts and counts that open', () => {
  // AIV-P1-685: the reason is the first thing in the row's details, so the row itself stays one line.
  it('Scenario: Each row gives a one-line cited reason, linking to the evidence item on the profile', async () => {
    showRanking([withReason(scoredRow(1, 'Sara Al Qahtani', 68, 84, []), false)]);
    expect(bodyRows()[0]?.textContent).not.toContain('Largest part of the score');
    await showDetails('Sara Al Qahtani');
    expect(document.body.textContent).toContain(
      'Largest part of the score: Evaluation design, backed at Advanced (4 of 5).',
    );
    expect(screen.getByRole('link', { name: 'Evaluation design' }).getAttribute('href')).toBe(
      `/app/candidates/p1?job=${JOB}#evidence-item-7`,
    );
    expect(screen.queryByText('Claim, not yet shown in work')).toBeNull();
  });

  it('AIV-P1-518: a backed row quotes the cited words under the highlight, with their source, linked to the item', async () => {
    const row = withReason(scoredRow(1, 'Sara Al Qahtani', 68, 84, []), false);
    const quote = { text: 'authored 412 of 460 commits', source: 'llm-eval-harness', checkedAt: null };
    showRanking([{ ...row, score: row.score && { ...row.score, quote } }]);
    await showDetails('Sara Al Qahtani');
    const details = bodyRows()[0]?.nextElementSibling as HTMLElement;
    expect(details.querySelector('mark')?.textContent).toBe(`cited evidence ${quote.text}`);
    expect(details.textContent).toContain('Strongest evidence');
    expect(screen.getByRole('link', { name: /llm-eval-harness/ }).getAttribute('href')).toBe(
      `/app/candidates/p1?job=${JOB}#evidence-item-7`,
    );
    expect(details.textContent).toContain('Largest part of the score');
  });

  // SAFETY: mutation check: the claim tag and the claim wording removed from ReasonLine -> this test failed.
  it('labels a claim in that line a claim, and says it counts 0', async () => {
    showRanking([withReason(scoredRow(1, 'Maria Santos', 0, 60, []), true)]);
    // The reason is the first line of the row's details (AIV-P1-685), not in the name or score cell.
    const cells = within(bodyRows()[0] as HTMLElement).getAllByRole('cell');
    expect(cells[1]?.textContent).toBe('MSMaria Santos');
    expect(cells[2]?.textContent).not.toContain('Claim, not yet');
    await showDetails('Maria Santos');
    expect(bodyRows()[0]?.nextElementSibling?.textContent).toContain(
      'Claim, not yet shown in workNo work inspected yet. Largest claim: Evaluation design, claimed at Advanced (4 of 5). A claim counts 0.',
    );
  });

  // SAFETY: mutation check: `claimShort` used without the claim’s own wording ("A claim counts 0." dropped from
  // `claimLevel`) -> this test failed: under the status the line still calls it a claim (AGENTS.md 1.6).
  // AIV-P1-263: the suggestion column carries the status; an "on paper" row’s reason line still drops the lead.
  it('Scenario: an "on paper" row needs more evidence, and its reason line drops the repeated lead', async () => {
    requestable(true, [withGlance(withReason(scoredRow(1, 'Kristine Dela Cruz', 0, 47, []), true), onPaper)]);
    await showDetails('Kristine Dela Cruz');
    const cell = bodyRows()[0]?.nextElementSibling as HTMLElement;
    expect(cell.textContent).toContain(
      'Largest claim: Evaluation design, claimed at Advanced (4 of 5). A claim counts 0.',
    );
    expect(cell.querySelector('mark')).toBeNull();
    expect(within(cell).getByRole('link', { name: 'Evaluation design' }).getAttribute('href')).toBe(
      `/app/candidates/p1?job=${JOB}#evidence-item-7`,
    );
    // The suggestion column is one tick away in Columns; the next step, in the row's menu, asks for evidence.
    await openMenu('Kristine Dela Cruz');
    expect(screen.getByRole('menuitem', { name: /^Request evidence/ })).toBeTruthy();
  });

  // The Gherkin’s thresholds, on the table: an icon and words, "Interview" supported, Maybe and Needs evidence neutral, never a warning colour.
  it.each([
    [82, 59, 'Interview', 'ok-text'],
    [75, 30, 'Verify first', 'info-text'],
    [55, 30, 'Maybe', 'text-2'],
    [28, 5, 'Needs evidence', 'text-2'],
  ] as const)('Scenario Outline: match %i, verified %i reads "%s"', async (backed, verified, words, tone) => {
    const row = scoredRow(1, 'Hessa Al Mazrouei', backed, 95, []);
    showRanking([{ ...row, score: { ...(row.score as NonNullable<CandidateRow['score']>), verifiedScore: verified } }]);
    await userEvent.click(screen.getByText('Columns'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Suggestion' }));
    const status = within(table()).getByText(words);
    expect(status.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(status.className).toContain(`text-${tone}`);
    expect(screen.queryByText('Unlikely fit')).toBeNull();
  });

  it('Scenario: No suggestion before there is a result', () => {
    showRanking(six);
    for (const row of bodyRows().slice(1))
      expect(within(row).queryByText(/^(Interview|Verify first|Maybe|Needs evidence)$/)).toBeNull();
  });

  it('Scenario: Before scoring, one line: an unscored applicant says where its CV is and nothing else', () => {
    showRanking(six);
    const lines = within(notAssessed()).getAllByRole('row');
    expect(lines[4]?.textContent).toBe('Unnamed applicantcv-f.pdfAssessing the evidence…');
    for (const line of lines) expect(line.textContent).not.toContain('Not yet available');
  });

  it('Scenario: "Compare top 3" opens Compare with the top three, for a member who may compare', () => {
    showRanking(nine, false, ['compare']);
    expect(screen.getByRole('link', { name: 'Compare top 3' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/compare?ids=p1,p2,p3`,
    );
    cleanup();
    showRanking(nine);
    expect(screen.queryByRole('link', { name: 'Compare top 3' })).toBeNull();
    cleanup();
    showRanking(nine.slice(0, 2), false, ['compare']);
    expect(screen.queryByRole('link', { name: 'Compare top 3' })).toBeNull();
  });

  it('Scenario: "Missing critical evidence" shows a count that expands to the missing competencies', async () => {
    showRanking([scoredRow(1, 'Sara Al Qahtani', 68, 84, ['Product judgement', 'Retrieval and evaluation'])]);
    await userEvent.click(screen.getByText('Columns'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Missing critical evidence' }));
    const count = within(table()).getByText('2 competencies');
    const details = count.closest('details');
    expect(details?.open).toBe(false);
    await userEvent.click(count);
    expect(details?.open).toBe(true);
    expect(
      within(details as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Product judgement', 'Retrieval and evaluation']);
  });

  it('Scenario: The Columns menu closes with Escape, and focus returns to "Columns"', async () => {
    showRanking(nine);
    const button = screen.getByText('Columns');
    await userEvent.click(button);
    expect(screen.getByRole('checkbox', { name: 'Second source' })).toBeTruthy();
    screen.getByRole('checkbox', { name: 'Second source' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('checkbox', { name: 'Second source' })).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe('Scenario: Filter by missing evidence', () => {
  it('"Retrieval and evaluation" lists Arjun and Huda, and Sara is not listed', async () => {
    showRanking(nine);
    await chooseOption(
      userEvent,
      screen.getByRole('combobox', { name: 'Missing evidence' }),
      'Retrieval and evaluation',
    );
    expect(bodyRows().map((r) => within(r).getAllByRole('cell')[1]?.textContent)).toEqual([
      'AMArjun Menon',
      'HMHuda Al Mansoori',
    ]);
  });

  // AIV-P1-278 "Every competency is in the Missing-evidence filter".
  it('lists every competency of the approved scoring guide, and a non-mandatory one below its need still matches', async () => {
    const names = ['Product judgement', 'Retrieval and evaluation', 'LLM systems in production', 'Arabic NLP'];
    const huda = scoredRow(1, 'Huda Al Mansoori', 40, 60, []);
    const rows = [
      {
        ...huda,
        score: huda.score && {
          ...huda.score,
          skills: [{ name: 'Arabic NLP', proven: 1, claimed: 1, levelNeeded: 3, weightPercent: 10, points: 3 }],
        },
      },
    ];
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={rows}
          bulkActions={[]}
          competencies={names}
        />
      </IntlProvider>,
    );
    const filter = screen.getByRole('combobox', { name: 'Missing evidence' });
    expect(await listedOptions(userEvent, filter)).toEqual(['Any', ...names]);
    await chooseOption(userEvent, filter, 'Arabic NLP');
    expect(bodyRows()).toHaveLength(1);
  });

  it('search narrows by name, and no match says so', async () => {
    showRanking(nine);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'zzz');
    expect(within(table()).getByText('No candidates match these filters.')).toBeTruthy();
  });

  // AIV-P1-322 "A filtered view says what is hidden": the footer says how many show of the assessed, other counts stay.
  // SAFETY: mutation check: footer `assessed` given the shown rows' count -> this test failed ("Showing 1 of 1")
  it('under a search the footer says "Showing 1 of 8" and the other counts stay at 8', async () => {
    showRanking(nine, false, ['compare']);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'Sara');
    expect(screen.getByText(/^Showing 1 of 8$/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All 8' })).toBeTruthy();
    expect(within(table()).getByRole('checkbox', { name: 'Select all 1 shown' })).toBeTruthy();
  });

  it('the Columns menu hides a column and shows it again', async () => {
    showRanking(nine);
    await userEvent.click(screen.getByText('Columns'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Stage' }));
    expect(within(table()).queryByRole('columnheader', { name: 'Stage' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Stage' }));
    expect(within(table()).getByRole('columnheader', { name: 'Stage' })).toBeTruthy();
  });
});

// AIV-P1-322 "Empty job": no applications, so no counts, no "not assessed" line, and "Add CVs".
describe('Scenario: Empty job', () => {
  it('says there are no candidates yet and offers "Add CVs"', () => {
    showRanking([]);
    expect(within(table()).getByText(/^No candidates yet\. Add CVs to see the ranking\./)).toBeTruthy();
    expect(within(table()).getByRole('link', { name: 'Add CVs' }).getAttribute('href')).toBe(`/app/jobs/${JOB}/import`);
    expect(screen.queryByRole('heading', { name: /not assessed yet/ })).toBeNull();
    expect(screen.queryByText(/^Showing /)).toBeNull();
  });
});

describe('Scenario: Job without an approved scoring guide', () => {
  it('says "Starts once the scoring guide is approved." with a link "Send scoring guide for approval" to the scoring guide, and keeps applicants listed', () => {
    showRanking([{ id: 'a9', personId: 'p9', name: 'Huda Rahman', stage: 'new', score: null }], true);
    expect(screen.getByText('Starts once the scoring guide is approved.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Send scoring guide for approval' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/rubric`,
    );
    expect(notAssessed().textContent).toMatch(/^HRHuda Rahman/);
    expect(
      within(table()).getByText('No approved scoring guide yet. Nothing is ranked until one is approved.'),
    ).toBeTruthy();
  });
});

describe('Scenario: When every evidence score is 0, one plain banner says so (AIV-P1-165 §9)', () => {
  // SAFETY: mutation check: filtered rows with a backed score of 0 out of useRankingController's rows -> this test failed
  it('shows the banner and the claims order, and lists every candidate, none hidden', () => {
    showRanking([
      scoredRow(1, 'Daniel Novak', 0, 78, []),
      scoredRow(2, 'Priya Nair', 0, 77, []),
      { id: 'a9', personId: 'p9', name: 'Maria Santos', stage: 'new', score: null },
    ]);
    expect(screen.getAllByText(NO_BACKING)).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 2, name: /^Not verified\s*No candidate has an evidence-backed lead$/ }),
    ).toBeTruthy();
    expect(screen.getByText(/^Grouped by the “up to” score, which rests on claims/)).toBeTruthy();
    expect(screen.queryByText(/^Ranked by the score backed by evidence/)).toBeNull();
    const names = ['Daniel Novak', 'Priya Nair'];
    expect(bodyRows().map((row) => names.find((name) => row.textContent?.includes(name)))).toEqual(names);
    expect(notAssessed().textContent).toContain('Maria Santos');
  });

  it('states the bands in the intro', () => {
    showRanking([scoredRow(1, 'Daniel Novak', 0, 78, [])]);
    expect(
      screen.getByText(
        'Grouped by the “up to” score, which rests on claims, in bands of 10 points, then by name, A to Z. Every candidate stays in the list.',
      ),
    ).toBeTruthy();
  });

  it('shows no banner once anyone has an evidence score', () => {
    showRanking([scoredRow(1, 'Daniel Novak', 55, 78, []), scoredRow(2, 'Priya Nair', 0, 77, [])]);
    expect(screen.queryByText(NO_BACKING)).toBeNull();
    expect(screen.getByText(/^Ranked by the score backed by evidence:/)).toBeTruthy();
  });
});

const disclosure = () => screen.getByText('How this is ordered').closest('details') as HTMLDetailsElement;
/** The one line: everything beside the disclosure, which is closed. */
const line = () =>
  [...(disclosure().parentElement?.children ?? [])].filter((el) => el !== disclosure()).map((el) => el.textContent);

describe('One line of explanation, the detail behind "How this is ordered" (AIV-P1-255)', () => {
  const SHORT = 'Ranked by the score backed by evidence: inspected work and interview ratings count. A claim counts 0.';
  const BASIS = 'Scores and needed levels met are counted from inspected work and what interviewers saw.';

  // SAFETY: mutation check: removed the ValueBasis from the one-line explanation -> both tests below failed
  // (the line had no "Observed").
  it('nobody inspected yet: "Not verified", its sentence and "Observed" stay visible with the disclosure closed', async () => {
    showRanking([scoredRow(1, 'Daniel Novak', 0, 78, []), scoredRow(2, 'Priya Nair', 0, 77, [])]);
    expect(disclosure().open).toBe(false);
    expect(line()).toEqual([NO_BACKING, 'Observed']);
    expect(screen.getByRole('heading', { level: 2, name: /^Not verified/ })).toBeTruthy();
    // Moved, not cut (AGENTS.md 1.5, 1.7): the order, the band rule with its own marker, and the scores' basis.
    expect([...disclosure().querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Grouped by the “up to” score, which rests on claims, in bands of 10 points, then by name, A to Z. Every candidate stays in the list.',
      'Observed Candidates with only claims are grouped in bands of 10 points of the “up to” score: that is how far the score moved when the same CV was read again (measured 4 December 2026). Within a band, candidates are listed by name, A to Z.',
      BASIS,
    ]);
    await userEvent.click(screen.getByText('How this is ordered'));
    expect(disclosure().open).toBe(true);
  });

  it('with backed evidence: the short intro and "Observed", the basis in the disclosure', () => {
    showRanking([scoredRow(1, 'Hessa Al Mazrouei', 35, 85, [])]);
    expect(disclosure().open).toBe(false);
    expect(line()).toEqual([SHORT, 'Observed']);
    expect([...disclosure().querySelectorAll('p')].map((p) => p.textContent)).toEqual([BASIS]);
    // The line under the filters is gone: the basis sentence is on the page once.
    expect(screen.getAllByText(BASIS)).toHaveLength(1);
  });
});

const at = (rank: number, row: CandidateRow): CandidateRow => ({
  ...row,
  score: row.score && { ...row.score, rank },
});
const tied = (row: CandidateRow): CandidateRow => ({ ...row, score: row.score && { ...row.score, tiedTo: 4 } });

describe('Claims-only candidates in tied bands of the "up to" score (AIV-P1-244)', () => {
  // As toCandidateRows hands them over: assessment’s order, every row of a shared band on its first and last positions.
  const banded = [
    scoredRow(1, 'Hessa Al Mazrouei', 72, 85, []),
    tied(at(2, scoredRow(2, 'Kristine Dela Cruz', 0, 47, []))),
    tied(at(2, scoredRow(3, 'Noura Al Ketbi', 0, 41, []))),
    tied(at(2, scoredRow(4, 'Imran Qureshi', 0, 49, []))),
    scoredRow(5, 'Lukas Schmidt', 0, 12, []),
  ];

  it('draws no band heading or number on claims-only rows, orders a band by name, and keeps each score', () => {
    showRanking(banded);
    const bodies = within(table()).getAllByRole('rowgroup').slice(1);
    expect(bodies.map((body) => within(body).queryByRole('rowheader')?.textContent ?? null)).toEqual([null]);
    // Inside the shared band the rows read by name, A to Z (AIV-P1-692).
    const names = ['Hessa Al Mazrouei', 'Imran Qureshi', 'Kristine Dela Cruz', 'Noura Al Ketbi', 'Lukas Schmidt'];
    const people = bodyRows();
    expect(people.map((row) => names.find((name) => row.textContent?.includes(name)))).toEqual(names);
    // Only a backed row has a number; a claim never reads as a place (AGENTS.md 1.6).
    expect(people.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['1', '', '', '', '']);
    expect(people[2]?.textContent).toContain('up to 47 if claims hold');
    expect(people[1]?.textContent).not.toMatch(/up to \d+–\d+/);
    expect(people[0]?.textContent).toContain('up to 85 if claims hold');
  });

  it('states the band width and its basis, "Observed", under "How this is ordered"', () => {
    showRanking(banded);
    const rule = screen.getByText(/^Candidates with only claims are grouped in bands of 10 points/);
    expect(rule.textContent).toBe(
      'Observed Candidates with only claims are grouped in bands of 10 points of the “up to” score: that is how far the score moved when the same CV was read again (measured 4 December 2026). Within a band, candidates are listed by name, A to Z.',
    );
  });

  it('states no band when every backed score is above 0', () => {
    showRanking([scoredRow(1, 'Hessa Al Mazrouei', 72, 85, [])]);
    expect(screen.queryByText(/^Candidates with only claims/)).toBeNull();
    expect(within(table()).queryAllByRole('rowheader')).toHaveLength(0);
  });
});

describe('Scenario: Empty, loading and error', () => {
  it('a job with no applicants says how ranking starts, with no filters or footer', () => {
    showRanking([]);
    expect(screen.getByText(/^No candidates yet\./)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText(/nobody is rejected automatically/)).toBeNull();
  });

  it('a slow read shows skeleton rows', () => {
    show({ status: 'loading' });
    expect(table().getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('Loading the ranking…');
  });

  it('a failed read says "We could not load the ranking. Try again." and retries', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByRole('alert').textContent).toBe('We could not load the ranking. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const OMAR_1 = '0190d4a2-0000-7000-8000-0000000000a1';
const OMAR_2 = '0190d4a2-0000-7000-8000-0000000000a2';
const OMAR_3 = '0190d4a2-0000-7000-8000-0000000000a3';
const MERGE = '0190d4a2-0000-7000-8000-0000000000b1';
const FILE_1 = '0190d4a2-0000-7000-8000-0000000000f1';
const FILE_2 = '0190d4a2-0000-7000-8000-0000000000f2';
const omarSurvivor = {
  name: 'Omar Al Suwaidi',
  emails: ['omar.alsuwaidi@example.com'],
  phones: ['+971500000101'],
  files: [{ fileId: FILE_1, name: 'omar-al-suwaidi.pdf', receivedAt: new Date('2026-11-03T08:00:00.000Z') }],
  applications: [
    { job: 'Staff Backend Engineer', stage: 'in_process' as const, sources: ['linkedin' as const], keepsStage: null },
  ],
  evidenceSources: 2,
  score: null,
};
const possibleOmar: RowDuplicates = {
  personId: OMAR_2,
  mergedCount: 0,
  undo: null,
  possible: [
    {
      personId: OMAR_1,
      name: 'Omar Al Suwaidi',
      reasons: ['same_name'],
      from: 'Staff Backend Engineer',
      survivor: omarSurvivor,
      merged: {
        name: 'Omar Alsuwaidi',
        emails: ['o.suwaidi@example.com'],
        phones: [],
        files: [{ fileId: FILE_2, name: null, receivedAt: new Date('2026-11-12T08:00:00.000Z') }],
        applications: [
          { job: 'Senior AI Engineer', stage: 'new', sources: ['email'], keepsStage: null },
          { job: 'Staff Backend Engineer', stage: 'new', sources: ['whatsapp'], keepsStage: 'in_process' },
        ],
        evidenceSources: 1,
        score: null,
      },
    },
  ],
};
const phoneOnly = (name: string, email: string) => ({
  ...omarSurvivor,
  name,
  emails: [email],
  phones: ['+447700900202'],
  files: [],
});
/** The text a button's `aria-describedby` points at. */
const description = (button: HTMLElement) =>
  document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent;
const omarRow: CandidateRow = {
  id: 'a20',
  personId: OMAR_2,
  name: 'Omar Alsuwaidi',
  stage: 'new',
  score: null,
  duplicates: possibleOmar,
};

describe('Scenario: A likely duplicate needs a person (AIV-P1-018)', () => {
  it('the row says where the match is from and why, "Possible duplicate of Omar Al Suwaidi from “Staff Backend Engineer”: same name." with "Merge?", and nothing is sent (AIV-P1-284, AIV-P1-475)', () => {
    showRanking([omarRow]);
    expect(notAssessed().textContent).toContain(
      'Possible duplicate of Omar Al Suwaidi from “Staff Backend Engineer”: same name.Merge?',
    );
    expect(fake.merge).not.toHaveBeenCalled();
  });

  it('a match on no other job the viewer can see reads without "from"', () => {
    const [possible] = possibleOmar.possible;
    if (!possible) throw new Error('possibleOmar has a possible duplicate');
    showRanking([{ ...omarRow, duplicates: { ...possibleOmar, possible: [{ ...possible, from: null }] } }]);
    expect(notAssessed().textContent).toContain('Possible duplicate of Omar Al Suwaidi: same name.Merge?');
  });

  it('AIV-P1-782: before anything changes the preview states both scores and that the one who stays is assessed again', async () => {
    const [possible] = possibleOmar.possible;
    if (!possible || !('survivor' in possible)) throw new Error('possibleOmar has a possible duplicate');
    const survivor = { ...possible.survivor, score: { backed: 62, upTo: 80 } };
    showRanking([{ ...omarRow, duplicates: { ...possibleOmar, possible: [{ ...possible, survivor }] } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    const dialog = screen.getByRole('dialog').textContent;
    expect(dialog).toContain('Score on this job62 of 100 backed by evidence · up to 80 if claims hold');
    expect(dialog).toContain('Score on this jobNot assessed for this job');
    expect(dialog).toContain('Omar Al Suwaidi is assessed again on the combined evidence, so the score can change.');
    expect(fake.merge).not.toHaveBeenCalled();
  });

  // AIV-P1-474: every earlier record is named, the one sharing contact first, each with its own "Merge?".
  it('Scenario: Every matching earlier record is named; merging the second folds into that one', async () => {
    const [byName] = possibleOmar.possible;
    if (!byName) throw new Error('possibleOmar has a possible duplicate');
    const byContact = {
      ...byName,
      personId: OMAR_3,
      reasons: ['same_email', 'same_phone', 'same_name'] as const,
      from: 'VP of Product',
    };
    fake.merge.mockResolvedValue({ ok: true });
    showRanking([
      {
        ...omarRow,
        duplicates: { ...possibleOmar, possible: [{ ...byContact, reasons: [...byContact.reasons] }, byName] },
      },
    ]);
    expect(notAssessed().textContent).toContain(
      'Possible duplicate of Omar Al Suwaidi from “VP of Product”: same email and phone.Merge?' +
        'Possible duplicate of Omar Al Suwaidi from “Staff Backend Engineer”: same name.Merge?',
    );
    // AIV-P1-776: one prompt with the number, opened to reach each "Merge?".
    await userEvent.click(within(notAssessed()).getByText('2 possible duplicates'));
    expect(within(notAssessed()).getByText('2 possible duplicates').closest('details')?.open).toBe(true);
    const [first, second] = screen.getAllByRole('button', { name: 'Merge?' });
    if (!first || !second) throw new Error('two Merge? buttons');
    // Each "Merge?" is described by its own flag, so a screen reader can tell them apart.
    expect(description(first)).toContain('from “VP of Product”: same email and phone');
    expect(description(second)).toContain('from “Staff Backend Engineer”: same name');
    await userEvent.click(second);
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'Same CV');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    expect(fake.merge).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      survivorId: OMAR_1,
      mergedId: OMAR_2,
      reason: 'Same CV',
    });
  });

  // AIV-P2-219: a recruiter in a group, and a record that is also on a job she does not see.
  it('Scenario: A merge that reaches a hidden job. The row says "Ask an admin to do this." with no "Merge?" and no job named, and a merge refused that way says so too', async () => {
    showRanking([
      {
        ...omarRow,
        duplicates: {
          ...possibleOmar,
          possible: [{ personId: OMAR_1, name: 'Omar Al Suwaidi', reasons: ['same_name'], askAdmin: true }],
        },
      },
    ]);
    expect(notAssessed().textContent).toContain(
      'Possible duplicate of Omar Al Suwaidi: same name. Ask an admin to do this.',
    );
    expect(screen.queryByRole('button', { name: 'Merge?' })).toBeNull();
    cleanup();

    // Hidden since the page was read: the confirm is refused, and the card says whose it is to do.
    fake.merge.mockResolvedValue({ ok: false, error: 'askAdmin' });
    showRanking([omarRow]);
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'Same CV');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    expect(await within(dialog).findByText('Ask an admin to do this.')).toBeTruthy();
  });

  it('rows without duplicates, and viewers who get none, show no prompt', () => {
    showRanking(nine);
    expect(screen.queryByText(/Possible duplicate/)).toBeNull();
    expect(screen.queryByText(/duplicates? merged/)).toBeNull();
  });
});

describe('Scenario: Merge preview', () => {
  // SAFETY: mutation check: dropped confirmDisabled from the merge card -> this test failed (Merge pressed with no reason)
  it('"Merge?" previews the applications, their stages, sources and evidence that combine and "Nothing is deleted"; Confirm sends the reason', async () => {
    fake.merge.mockResolvedValue({ ok: true });
    showRanking([omarRow]);
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview: merge Omar Alsuwaidi into Omar Al Suwaidi' });
    expect(dialog.textContent).toContain('Same name');
    // AIV-P1-475: each record's name, emails, phones and files, side by side; what does not match is marked.
    expect(dialog.textContent).toContain(
      'Omar Al Suwaidi (stays)NameOmar Al SuwaidiEmailomar.alsuwaidi@example.comDifferentPhone+971500000101' +
        'Score on this jobNot assessed for this jobCV and filesomar-al-suwaidi.pdf (opens in a new tab) added 3 November 2026Staff Backend EngineerStage: In processLinkedIn2 evidence sources',
    );
    expect(dialog.textContent).toContain(
      'Omar Alsuwaidi (merged in)NameOmar AlsuwaidiEmailo.suwaidi@example.comDifferentPhoneNone on fileScore on this jobNot assessed for this jobCV and filesFile (opens in a new tab) added 12 November 2026',
    );
    // The file opens through the 5-minute link route by its opaque id, in a new tab, never a URL holding the file.
    const file = within(dialog).getByRole('link', { name: /^omar-al-suwaidi\.pdf\s*\(opens in a new tab\)$/ });
    expect(file.getAttribute('href')).toBe(`/api/files/${FILE_1}/link`);
    expect(file.getAttribute('target')).toBe('_blank');
    // A job both applied to keeps one application, at the stage of the one that stays.
    expect(dialog.textContent).toContain(
      'File (opens in a new tab) added 12 November 2026Senior AI EngineerStage: NewEmailStaff Backend EngineerStage: New. Both applied to ' +
        'this job: the applications combine at the stage of the one that stays, In process.WhatsApp1 evidence source',
    );
    expect(dialog.textContent).toContain('Nothing is deleted.');
    const confirm = within(dialog).getByRole('button', { name: 'Merge' });
    await userEvent.click(confirm);
    expect(fake.merge).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'Same CV');
    await userEvent.click(confirm);
    expect(fake.merge).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      survivorId: OMAR_1,
      mergedId: OMAR_2,
      reason: 'Same CV',
    });
    expect(fake.refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Merged. Both records are now one candidate.')).toBeTruthy();
  });

  it('Scenario: Differences are marked: Arjun Menon against Kristine Dela Cruz on a shared phone only', async () => {
    const [omar] = possibleOmar.possible;
    if (!omar) throw new Error('possibleOmar has a possible duplicate');
    showRanking([
      {
        ...omarRow,
        name: 'Arjun Menon',
        duplicates: {
          ...possibleOmar,
          possible: [
            {
              ...omar,
              name: 'Kristine Dela Cruz',
              reasons: ['same_phone'],
              survivor: phoneOnly('Kristine Dela Cruz', 'kristine.delacruz@example.com'),
              merged: phoneOnly('Arjun Menon', 'arjun.menon@example.com'),
            },
          ],
        },
      },
    ]);
    expect(notAssessed().textContent).toContain(
      'Possible duplicate of Kristine Dela Cruz from “Staff Backend Engineer”: same phone.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview: merge Arjun Menon into Kristine Dela Cruz' });
    expect(within(dialog).getByText('Same phone')).toBeTruthy();
    expect(dialog.textContent).toContain(
      'NameKristine Dela CruzDifferentEmailkristine.delacruz@example.comDifferentPhone+447700900202Score on this jobNot assessed for this jobCV and filesNone on file',
    );
    expect(dialog.textContent).toContain(
      'NameArjun MenonDifferentEmailarjun.menon@example.comDifferentPhone+447700900202Score on this jobNot assessed for this jobCV',
    );
    expect(within(dialog).getByRole('button', { name: 'Merge' }).hasAttribute('disabled')).toBe(true);
  });

  it('a refused merge says nothing was changed and keeps the preview open', async () => {
    fake.merge.mockResolvedValue({ ok: false, error: 'refused' });
    showRanking([omarRow]);
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'Same CV');
    await userEvent.click(screen.getByRole('button', { name: 'Merge' }));
    expect(screen.getByRole('alert').textContent).toBe('That did not go through.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

const sneha = (undo: RowDuplicates['undo']): CandidateRow => ({
  id: 'a30',
  personId: OMAR_1,
  name: 'Sneha Iyer',
  stage: 'new',
  score: null,
  duplicates: { personId: OMAR_1, mergedCount: 2, undo, possible: [] },
});

describe('Scenario: Exact duplicates merged, and undo for admins', () => {
  it('the row shows "2 duplicates merged"; with no undo to offer there is no "Undo merge"', () => {
    showRanking([sneha(null)]);
    expect(notAssessed().textContent).toContain('2 duplicates merged');
    expect(screen.queryByRole('button', { name: 'Undo merge' })).toBeNull();
  });

  it('an admin undoes the newest merge with a reason, after the preview', async () => {
    fake.undo.mockResolvedValue({ ok: true });
    showRanking([sneha({ mergeId: MERGE, name: 'Sneha Iyer' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Undo merge' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview: undo the merge of Sneha Iyer' });
    expect(dialog.textContent).toContain('Sneha Iyer becomes a separate candidate again');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Two different people');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Undo merge' }));
    expect(fake.undo).toHaveBeenCalledExactlyOnceWith({ mergeId: MERGE, reason: 'Two different people' });
    expect(screen.getByText('Merge undone. Both people are separate again.')).toBeTruthy();
  });
});

// AIV-P1-036: a recruiter the server allows Compare.
const selectable = () => showRanking(nine, false, ['compare']);
const pick = (name: string) => userEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));
const bar = () => screen.getByRole('region', { name: 'Bulk actions' });

const comparable = (rows: CandidateRow[]) => (
  <IntlProvider {...intl}>
    <Ranking
      canSendEvidence
      followUpPolicy={POLICY}
      jobId={JOB}
      awaitingRubric={false}
      rows={rows}
      bulkActions={['compare']}
    />
  </IntlProvider>
);

describe('Scenario: Compare three (AIV-P1-036)', () => {
  it('three ticked rows show "3 selected", and "Compare" opens the comparison with those three person ids', async () => {
    selectable();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    for (const name of ['Huda Al Mansoori', 'Sara Al Qahtani', 'Arjun Menon']) await pick(name);
    expect(within(bar()).getByRole('status').textContent).toBe('3 selected');
    // The selection is in the URL as opaque application ids; the comparison gets the person ids in rank order.
    expect(new URLSearchParams(window.location.search).get('selected')?.split(',').toSorted()).toEqual([
      'a1',
      'a2',
      'a3',
    ]);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Compare' }));
    expect(fake.push).toHaveBeenCalledExactlyOnceWith(`/app/jobs/${JOB}/compare?ids=p1,p2,p3`);
  });

  it('the selection survives a filter, and the bar says how many selected rows are not shown', async () => {
    selectable();
    await pick('Sara Al Qahtani');
    await pick('Arjun Menon');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'Sara');
    expect(within(bar()).getByRole('status').textContent).toBe('2 selected · 1 not shown in the table');
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search candidates' }));
    expect(within(bar()).getByRole('status').textContent).toBe('2 selected');
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select Arjun Menon' }).checked).toBe(true);
  });

  it('a selection in the URL is restored, and ids that are not rows of this job are ignored', () => {
    replaceState(null, '', '/?selected=a2,not-a-row,a1');
    selectable();
    expect(within(bar()).getByRole('status').textContent).toBe('2 selected');
  });

  it('ticks stay when a refresh hands the page new rows (a CV still being read refreshes it)', async () => {
    const { rerender } = render(comparable(nine));
    await pick('Sara Al Qahtani');
    await pick('Arjun Menon');
    rerender(comparable(nine.map((row) => ({ ...row }))));
    expect(within(bar()).getByRole('status').textContent).toBe('2 selected');
  });

  // AIV-P1-149. SAFETY: mutation check: read the selection from useSearchParams() on every render -> this test failed
  it('the URL is only a mirror: what useSearchParams says after the first render does not undo a tick', async () => {
    selectable();
    await pick('Sara Al Qahtani');
    expect(window.location.search).toBe('?selected=a1');
    window.history.replaceState(null, '', '/');
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select Sara Al Qahtani' }).checked).toBe(true);
    expect(within(bar()).getByRole('status').textContent).toBe('1 selected');
  });
});

// AIV-P1-047: any number the recruiter ticks, from two (owner decision 26 Nov 2026); the upper limit of ten is
// selection.test.ts’s.
describe('Scenario: Compare takes two or more (AIV-P1-036, AIV-P1-047)', () => {
  it('with one selected "Compare" is disabled and reads "Choose 2 or more to compare"; with four it opens all four', async () => {
    selectable();
    await pick('Sara Al Qahtani');
    const one = within(bar()).getByRole<HTMLButtonElement>('button', { name: 'Choose 2 or more to compare' });
    expect(one.disabled).toBe(true);
    await userEvent.click(one);
    expect(fake.push).not.toHaveBeenCalled();
    for (const name of ['Arjun Menon', 'Huda Al Mansoori', 'Daniel Novak']) await pick(name);
    expect(within(bar()).getByRole('status').textContent).toBe('4 selected');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Compare' }));
    expect(fake.push).toHaveBeenCalledExactlyOnceWith(`/app/jobs/${JOB}/compare?ids=p1,p2,p3,p4`);
  });
});

describe('Scenario: Interviewers cannot act in bulk (AIV-P1-036)', () => {
  it('a member the server gives no bulk action sees no checkboxes and no bar, even with a selection in the URL', () => {
    replaceState(null, '', '/?selected=a1,a2');
    showRanking(nine);
    expect(within(table()).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });
});

// AIV-P1-036 with AIV-P1-038/039: the shared evidence request preview for the selection. The server actions are faked;
// the send’s authorisation, outbox and audit are in features/evidence-requests/services/evidenceRequest.test.ts.
const requestable = (canSendEvidence = true, rows = nine) =>
  render(
    <IntlProvider {...intl}>
      <Ranking
        canSendEvidence={canSendEvidence}
        followUpPolicy={POLICY}
        jobId={JOB}
        jobTitle="Senior AI Engineer"
        awaitingRubric={false}
        rows={rows}
        bulkActions={['requestEvidence', 'addToPack']}
      />
    </IntlProvider>,
  );
const drafted = ({ candidateId }: { candidateId: string }) =>
  Promise.resolve({
    status: 'ready',
    draft: {
      requestId: `r-${candidateId}`,
      saved: null,
      claims: ['Cut the cost per request by 40%.'],
      asks: [],
      links: [],
      drafted: { phrases: ['the cost-per-request reduction'], examples: ['a dashboard export'] },
      listedProfile: false,
    },
  });

const barWords = () =>
  within(bar())
    .getAllByRole('button')
    .map((button) => [button.getAttribute('aria-label') ?? button.textContent, button.textContent]);
const showBar = (people = 12) =>
  render(
    <IntlProvider {...intl}>
      <Ranking
        canSendEvidence
        followUpPolicy={POLICY}
        jobId={JOB}
        jobTitle="Senior AI Engineer"
        awaitingRubric={false}
        rows={Array.from({ length: people }, (_, i) =>
          scoredRow(i + 1, `Candidate ${i + 1}`, 60 - i, 80, ['Test data']),
        )}
        bulkActions={['chooseForInterview', 'addToPack', 'requestEvidence', 'message', 'compare']}
      />
    </IntlProvider>,
  );

describe('Scenario: A crowded bulk bar fits (AIV-P1-724)', () => {
  it('each action shows a short word its full accessible name contains, and a disabled one keeps its reason', async () => {
    showBar();
    await pick('Candidate 1');
    expect(barWords()).toEqual([
      ['Choose for interview', 'Interview'],
      ['Add to decision pack', 'Pack'],
      ['Request evidence', 'Evidence'],
      ['Message', 'Message'],
      ['Choose 2 or more to compare', '2 or more to compare'],
      ['Select all 12 matching', 'All 12'],
      ['Clear selection', ''],
    ]);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Select all 12 matching' }));
    expect(barWords()).toEqual([
      ['Choose for interview', 'Interview'],
      ['Add to decision pack', 'Pack'],
      ['Request evidence from up to 10 at a time', 'Evidence from up to 10'],
      ['Message', 'Message'],
      ['Compare up to 10 at a time', 'Compare up to 10'],
      ['Clear selection', ''],
    ]);
    for (const [name = '', shown = ''] of barWords()) expect(name.toLowerCase()).toContain(shown?.toLowerCase());
  });

  it('past fifty selected, "Message" is disabled and its short words give the limit', async () => {
    showBar(51);
    await pick('Candidate 1');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Select all 51 matching' }));
    const message = within(bar()).getByRole<HTMLButtonElement>('button', { name: 'Message up to 50 at a time' });
    expect(message.textContent).toBe('Message up to 50');
    expect(message.disabled).toBe(true);
  });

  it('"Clear selection" says so in a tooltip on keyboard focus, its icon hidden', async () => {
    showBar();
    await pick('Candidate 1');
    const clear = within(bar()).getByRole('button', { name: 'Clear selection' });
    expect(clear.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    within(bar()).getByRole('button', { name: 'Select all 12 matching' }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(clear);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Clear selection');
  });
});

describe('Scenario: Request evidence previews first (AIV-P1-036)', () => {
  // SAFETY: mutation check: called onSend from the bar’s onPreview -> this test failed (sent before the confirm)
  it('three selected open "Preview: evidence requests to 3 people", "Not sent yet"; only "Send 3 requests" sends', async () => {
    fake.openRequest.mockImplementation(drafted);
    fake.sendRequests.mockResolvedValue({ status: 'sent', count: 3 });
    requestable();
    for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori']) await pick(name);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    const card = await screen.findByRole('dialog', { name: 'Preview: evidence requests to 3 people' });
    expect(within(card).getByText('Not sent yet')).toBeTruthy();
    // One draft per selected person, by person id: the drafts are theirs, not the application’s.
    expect(fake.openRequest.mock.calls.map(([input]) => input.candidateId).toSorted()).toEqual(['p1', 'p2', 'p3']);
    expect(fake.sendRequests).not.toHaveBeenCalled();
    // AIV-P1-517: the reason, each request's audit note.
    const reason = within(card).getByRole('textbox', { name: 'Reason, recorded in the audit log' });
    // AIV-P1-801, R24: the person's own words, so it starts empty and Send waits for it.
    expect(reason).toHaveProperty('value', '');
    expect(within(card).getByRole('button', { name: 'Send 3 requests' })).toHaveProperty('disabled', true);
    await userEvent.type(reason, 'Missing backlog evidence');
    await userEvent.click(within(card).getByRole('button', { name: 'Send 3 requests' }));
    expect(fake.sendRequests).toHaveBeenCalledExactlyOnceWith({
      requests: ['r-p1', 'r-p2', 'r-p3'].map((requestId) => expect.objectContaining({ requestId })),
      followUp: true,
      reason: 'Missing backlog evidence',
    });
    expect(
      await screen.findByText('3 evidence requests sent. My desk will tell you if anyone goes quiet.'),
    ).toBeTruthy();
    // As after the other bulk actions, the rows just sent to are no longer selected.
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('someone the preview leaves out is named with why; a failed draft is not "nothing to ask"', async () => {
    fake.openRequest.mockImplementation(({ candidateId }: { candidateId: string }) =>
      candidateId === 'p2'
        ? Promise.resolve({ status: 'alreadySent' })
        : candidateId === 'p3'
          ? Promise.reject(new Error('offline'))
          : drafted({ candidateId }),
    );
    requestable();
    for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori']) await pick(name);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    const card = await screen.findByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' });
    expect(card.textContent).toContain(
      'Not included: Arjun Menon (asked already) and Huda Al Mansoori (the request could not be drafted).',
    );
  });

  it('past ten selected, "Request evidence" is disabled with its reason', async () => {
    // Eighteen rows: the cast twice, each copy its own application and person.
    requestable(true, [...nine, ...nine.map((row) => ({ ...row, id: `${row.id}b`, personId: `${row.personId}b` }))]);
    await userEvent.click(within(table()).getByRole('checkbox', { name: 'Select all 10 shown' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select all 16 matching' }));
    const button = within(bar()).getByRole<HTMLButtonElement>('button', {
      name: 'Request evidence from up to 10 at a time',
    });
    expect(button.disabled).toBe(true);
    await userEvent.click(button);
    expect(fake.openRequest).not.toHaveBeenCalled();
  });

  it('Cancel sends nothing, and the page is usable again for the next preview', async () => {
    fake.openRequest.mockImplementation(drafted);
    requestable();
    for (const name of ['Sara Al Qahtani', 'Arjun Menon']) await pick(name);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    const first = await screen.findByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    await userEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Preview: evidence requests to 2 people' })).toBeNull();
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: /^Preview: evidence request/ })).getByRole('button', {
        name: 'Cancel',
      }),
    );
    expect(screen.queryByRole('dialog', { name: /^Preview: evidence request/ })).toBeNull();
    expect(fake.sendRequests).not.toHaveBeenCalled();
  });

  it('with sending off (the pilot) the bulk send stays disabled and says nothing leaves Credalent', async () => {
    fake.openRequest.mockImplementation(drafted);
    requestable(false);
    for (const name of ['Sara Al Qahtani', 'Arjun Menon']) await pick(name);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    const card = await screen.findByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    expect(within(card).getByRole<HTMLButtonElement>('button', { name: 'Send 2 requests' }).disabled).toBe(true);
    expect(card.textContent).toContain('nothing leaves Credalent');
  });
});

// AIV-P1-114: a recruiter chooses who to interview, after a preview. The server action is faked: these tests check what
// is shown and sent; the stage, interview and audit writes are in tests/integration/src/choose-for-interview.test.ts.
const choosable = (rows = nine) => showRanking(rows, false, ['chooseForInterview']);
const preview = () => screen.getByRole('dialog', { name: /^Preview: / });

// AIV-P1-801, R3: one person whose CV gave nothing usable widened the score column to 509 px and pushed the last columns
// off the card.
// SAFETY: mutation check: ScoreCell without `compact` -> this test failed (the whole sentence was in the column)
it('Scenario: R3 a CV that gave nothing says so in short words in the table', () => {
  const [first, ...rest] = nine;
  if (!first) throw new Error('no row');
  showRanking([{ ...first, score: null, noEvidence: true, cv: { state: 'nothingFound', retry: null } }, ...rest]);
  const status = within(table()).getByText('CV read, nothing found');
  expect(status.closest('[title]')?.getAttribute('title')).toContain('We read this CV but found nothing');
  // The whole sentence is there for a screen reader, and takes no room.
  expect(within(table()).getByText(/We read this CV/).className).toBe('sr-only');
});

// SAFETY: mutation check: useChooseController's onPreview also called chooseForInterview (applied on open) -> this
// describe's test and the "changes nothing until a person confirms" tests failed
describe('Scenario: Preview, then confirm (AIV-P1-114)', () => {
  // AIV-P1-784, F164.
  it('someone removed in another tab meanwhile: the page says so, and not as a success', async () => {
    fake.choose.mockResolvedValue({ ok: true, chosen: 0, nobody: 'removed' });
    choosable();
    await pick('Sara Al Qahtani');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    await userEvent.type(within(preview()).getByRole('textbox', { name: 'Reason' }), 'First shortlist');
    await userEvent.click(within(preview()).getByRole('button', { name: 'Choose 1 for interview' }));
    const said = await screen.findByText(/^Nobody was chosen: they were removed from this job meanwhile\./);
    expect(said.closest('[role="alert"]')).toBeTruthy();
    expect(said.closest('[role="status"]')).toBeNull();
    expect(screen.queryByText(/chosen for interview\. They are on the Interviews page/)).toBeNull();
  });

  // SAFETY: mutation check: dropped `|| !view.reasonValid` from confirmDisabled -> this test failed (sent with no reason)
  it('shows each person with their scores and gaps, round, interviewer and reason; only Confirm sends, with the reason', async () => {
    fake.choose.mockResolvedValue({ ok: true, chosen: 2 });
    choosable();
    await pick('Sara Al Qahtani');
    await pick('Arjun Menon');
    // Compare is not offered: its flag is off.
    expect(within(bar()).queryByRole('button', { name: /compare/i })).toBeNull();
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: 2 people chosen for interview');
    const text = preview().textContent;
    expect(
      within(preview()).getByRole('img', { name: '68 of 100 backed by evidence · up to 84 if claims hold' }),
    ).toBeTruthy();
    expect(text).toContain('To investigate: Product judgement');
    expect(text).toContain('To investigate: Retrieval and evaluation');
    expect(text).toContain('Round 1');
    expect(text).not.toContain('structured screen');
    // AIV-P1-281: no fixed "Interviewer: You"; the panel is picked when scheduling.
    expect(text).toContain('Interviewers: you, until you schedule.');
    expect(text).not.toContain('Interviewer: You');
    const reason = within(preview()).getByRole<HTMLTextAreaElement>('textbox', { name: 'Reason' });
    // AIV-P1-801, R24: never filled in for the person.
    expect(reason.value).toBe('');
    // Focus moves into the dialog, on Cancel (the design-system rule), so the keyboard path continues there.
    expect(document.activeElement).toBe(within(preview()).getByRole('button', { name: 'Cancel' }));
    expect(fake.choose).not.toHaveBeenCalled();

    expect(preview().textContent).toContain('Give a reason for this choice');
    const confirm = within(preview()).getByRole<HTMLButtonElement>('button', { name: 'Choose 2 for interview' });
    expect(confirm.disabled).toBe(true);
    await userEvent.click(confirm);
    expect(fake.choose).not.toHaveBeenCalled();

    await userEvent.type(reason, 'First shortlist');
    await userEvent.click(confirm);
    expect(fake.choose).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      applicationIds: ['a1', 'a2'],
      reason: 'First shortlist',
    });
    // The action’s revalidatePath returns the new rows; no refresh beside it (AIV-P1-171).
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /^Preview: / })).toBeNull();
    expect(screen.getByText(/2 people chosen for interview\. They are on the Interviews page/)).toBeTruthy();
    // The selection is cleared for good: no bar, no ticked row, nothing in the URL (AIV-P1-149).
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    expect(within(table()).queryAllByRole('checkbox', { checked: true })).toEqual([]);
    expect(new URLSearchParams(window.location.search).get('selected')).toBeNull();
  });
});

describe('Scenario: "Invite all 3" from My desk is a preview first (AIV-P1-266)', () => {
  it('opens the choose preview for the linked applications, in rank order; nothing is sent before Confirm', async () => {
    fake.choose.mockResolvedValue({ ok: true, chosen: 3 });
    // An id not on this job’s ranking is dropped, never chosen.
    replaceState(null, '', '/?invite=a3,a1,a2,a404');
    choosable();
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: 3 people chosen for interview');
    expect(fake.choose).not.toHaveBeenCalled();
    // SAFETY: mutation check: removed dropInviteFromUrl’s call in Ranking -> this assertion failed
    // Read once: a reload after confirming does not reopen the preview.
    expect(window.location.search).toBe('');
    await userEvent.type(within(preview()).getByRole('textbox', { name: 'Reason' }), 'First shortlist');
    await userEvent.click(within(preview()).getByRole('button', { name: 'Choose 3 for interview' }));
    expect(fake.choose).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      applicationIds: ['a1', 'a2', 'a3'],
      reason: 'First shortlist',
    });
  });
});

/** AIV-P2-012: Sara on the Round 2 shortlist and Arjun not advanced, by the hiring owner’s recorded decision. */
const decidedStage = (name: string | null) =>
  name === 'Sara Al Qahtani' ? 'round2_shortlist' : name === 'Arjun Menon' ? 'not_advanced' : null;

describe('Scenario: Someone already chosen is not chosen twice (AIV-P1-114)', () => {
  it('marks them "Already chosen for interview", counts only the others, and their row shows the next action', async () => {
    const rows = nine.map((row) => (row.name === 'Sara Al Qahtani' ? { ...row, stage: 'interview' as const } : row));
    choosable(rows);
    const sara = bodyRows().find((row) => row.textContent.includes('Sara Al Qahtani'));
    expect(sara?.textContent).toContain('Chosen for interview');
    await pick('Sara Al Qahtani');
    await pick('Arjun Menon');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: 1 person chosen for interview');
    expect(preview().textContent).toContain('Sara Al QahtaniAlready chosen for interview');
    expect(within(preview()).getByRole('button', { name: 'Choose 1 for interview' })).toBeTruthy();
  });

  // AIV-P2-012: a recorded decision is never reversed by choosing the person for Round 1 again.
  // SAFETY: mutation check: chosenOrDecided returned `stage === 'interview'` only -> this test failed (Sara and Arjun counted to choose)
  it('someone on the Round 2 shortlist or not advanced is not counted, the preview says why, and their row shows the stage', async () => {
    choosable(nine.map((row) => ({ ...row, stage: decidedStage(row.name) ?? row.stage })));
    const rows = bodyRows();
    expect(rows.find((row) => row.textContent.includes('Sara Al Qahtani'))?.textContent).toContain('Round 2 shortlist');
    expect(rows.find((row) => row.textContent.includes('Arjun Menon'))?.textContent).toContain('Not advanced');
    await pick('Sara Al Qahtani');
    await pick('Arjun Menon');
    await pick('Daniel Novak');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: 1 person chosen for interview');
    expect(preview().textContent).toContain(
      'Sara Al QahtaniOn the Round 2 shortlist by the hiring owner’s decision, so not chosen again',
    );
    expect(preview().textContent).toContain(
      'Arjun MenonNot advanced by the hiring owner’s decision, so not chosen again',
    );
    expect(within(preview()).getByRole('button', { name: 'Choose 1 for interview' })).toBeTruthy();
  });
});

describe('Scenario: Cancel changes nothing (AIV-P1-114)', () => {
  it('closes the preview and sends nothing', async () => {
    choosable();
    await pick('Daniel Novak');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(preview().textContent).toContain('No evidence gap to investigate');
    await userEvent.click(within(preview()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: /^Preview: / })).toBeNull();
    expect(fake.choose).not.toHaveBeenCalled();
  });
});

describe('Someone not assessed yet (AIV-P1-114)', () => {
  // SAFETY: mutation check: showed noGaps when row.score is null -> this test failed ("No evidence gap" for Huda)
  it('says the score is not yet available and claims no gap: no evidence is the gap', async () => {
    const huda = nine.find((row) => !row.score);
    if (!huda) throw new Error('The fixture has someone not assessed.');
    // Not in the table (AIV-P1-322): a selection from the URL can still hold them.
    replaceState(null, '', `/?selected=${huda.id}`);
    choosable([huda]);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(preview().textContent).toContain('Huda RahmanNot yet scored');
    expect(preview().textContent).not.toContain('No evidence gap');
    expect(preview().textContent).not.toContain('To investigate');
  });
});

describe('Scenario: An application from another job is refused (AIV-P1-114)', () => {
  it('says so, changes nothing and keeps the preview open', async () => {
    fake.choose.mockResolvedValue({ ok: false, error: 'notOnJob' });
    choosable();
    await pick('Sara Al Qahtani');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    await userEvent.type(within(preview()).getByRole('textbox', { name: 'Reason' }), 'First shortlist');
    await userEvent.click(within(preview()).getByRole('button', { name: 'Choose 1 for interview' }));
    expect(within(preview()).getByRole('alert').textContent).toContain(
      'This candidate has not applied to this job. Nothing was changed.',
    );
    expect(fake.refresh).not.toHaveBeenCalled();
  });
});

// AIV-P2-010: a recruiter adds candidates to a decision pack, after a preview. The server action is faked: these tests
// check what is shown and sent; the pack writes are in tests/integration/src/decisions.test.ts.
const PACK = '0190d4a2-0000-7000-9000-000000000300';
// The action’s input is checked whole, so these rows carry application ids shaped as the server’s are.
const uid = (id: string) => `0190d4a2-0000-7000-9000-${id.padStart(12, '0')}`;
const packable = (
  rows = nine,
  packs: { id: string; name: string; candidateIds: string[] }[] = [],
  bulkActions: BulkActionId[] = ['addToPack'],
) =>
  render(
    <IntlProvider {...intl}>
      <Ranking
        canSendEvidence
        followUpPolicy={POLICY}
        jobId={JOB}
        awaitingRubric={false}
        rows={rows.map((row) => ({ ...row, id: uid(row.id) }))}
        bulkActions={bulkActions}
        packs={packs}
        jobTitle="Senior AI Engineer"
      />
    </IntlProvider>,
  );
const openPack = async (...names: string[]) => {
  for (const name of names) await pick(name);
  await userEvent.click(within(bar()).getByRole('button', { name: 'Add to decision pack' }));
};

// SAFETY: mutation check: usePackController's onPreview also called addToDecisionPack (applied on open) -> the preview
// then add tests failed
describe('Scenario: Preview, then add (AIV-P2-010)', () => {
  // SAFETY: mutation check: made canConfirm ignore the pack name -> this test failed (sent with no name)
  // SAFETY: mutation check: dropped .min(1) from addToPackSchema.reason -> this test failed (Confirm enabled with no reason)
  it('lists the three with their evidence scores, needs a name for a new pack, and only Confirm sends', async () => {
    fake.pack.mockResolvedValue({ ok: true, packId: PACK, added: 3 });
    packable();
    await openPack('Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori');
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: add 3 candidates to a decision pack');
    for (const [backed, upTo] of [
      [68, 84],
      [64, 76],
      [61, 82],
    ])
      expect(
        within(preview()).getByRole('img', {
          name: `${backed} of 100 backed by evidence · up to ${upTo} if claims hold`,
        }),
      ).toBeTruthy();
    expect(within(preview()).getByRole<HTMLInputElement>('radio', { name: 'New pack' }).checked).toBe(true);
    // AIV-P1-290: a new pack’s name starts as "{job title} decision pack", editable; cleared, Confirm waits for one.
    const name = within(preview()).getByRole<HTMLInputElement>('textbox', { name: 'Pack name' });
    expect(name.value).toBe('Senior AI Engineer decision pack');
    await userEvent.clear(name);
    const confirm = within(preview()).getByRole<HTMLButtonElement>('button', { name: 'Add 3 to the pack' });
    expect(confirm.disabled).toBe(true);
    await userEvent.click(confirm);
    expect(fake.pack).not.toHaveBeenCalled();

    await userEvent.type(name, 'Round 2 shortlist');
    // AIV-P1-165: the reason is audited with each addition, so a blank one blocks Confirm.
    const reason = within(preview()).getByRole('textbox', { name: 'Reason, recorded in the audit log' });
    expect((reason as HTMLTextAreaElement).value).toBe('');
    expect(confirm.disabled).toBe(true);
    expect(within(preview()).getByText('Give a reason for adding them')).toBeTruthy();
    await userEvent.type(reason, 'Shortlist for the hiring decision');
    await userEvent.click(confirm);
    expect(fake.pack).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      applicationIds: ['a1', 'a2', 'a3'].map(uid),
      pack: { name: 'Round 2 shortlist' },
      reason: 'Shortlist for the hiring decision',
    });
    // The action’s revalidatePath returns the new rows; no refresh beside it (AIV-P1-171).
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(screen.getByText(/3 candidates added to Round 2 shortlist\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the pack' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/packs/${PACK}`,
    );
    // The selection is cleared for good: no bar, no ticked row, nothing in the URL (AIV-P1-149).
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    expect(within(table()).queryAllByRole('checkbox', { checked: true })).toEqual([]);
    expect(new URLSearchParams(window.location.search).get('selected')).toBeNull();
  });
});

describe('Scenario: Add to an existing pack (AIV-P2-010)', () => {
  it('offers the undecided pack first, marks who is in it already, and sends only the others', async () => {
    fake.pack.mockResolvedValue({ ok: true, packId: PACK, added: 1 });
    const rows = nine.map((row) => (row.name === 'Sara Al Qahtani' ? { ...row, inPack: true as const } : row));
    packable(rows, [{ id: PACK, name: 'Round 2 shortlist', candidateIds: ['p1'] }]);
    // AIV-P1-332: a real next step, the pack where the decision is recorded.
    await openMenu('Sara Al Qahtani');
    expect(screen.getByRole('menuitem', { name: 'Open decision pack, Sara Al Qahtani' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    // Huda Rahman is not assessed, so not in the table (AIV-P1-322): a selection from the URL still holds her.
    replaceState(null, '', `/?selected=${uid('a9')}`);
    cleanup();
    packable(rows, [{ id: PACK, name: 'Round 2 shortlist', candidateIds: ['p1'] }]);
    await openPack('Sara Al Qahtani', 'Daniel Novak');
    expect(
      within(preview()).getByRole<HTMLInputElement>('radio', { name: 'Round 2 shortlist (1 candidate)' }).checked,
    ).toBe(true);
    expect(preview().textContent).toContain('Sara Al QahtaniIn a decision pack');
    expect(preview().textContent).toContain('Huda RahmanNot yet scored, so not added: a pack holds each candidate’s');
    await userEvent.type(
      within(preview()).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
      'Shortlist for the hiring decision',
    );
    await userEvent.click(within(preview()).getByRole('button', { name: 'Add 1 to the pack' }));
    expect(fake.pack).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      applicationIds: [uid('a4')],
      pack: { packId: PACK },
      reason: 'Shortlist for the hiring decision',
    });
  });
});

describe('Scenario: Cannot add from another job (AIV-P2-010)', () => {
  it('says so, changes nothing and keeps the preview open', async () => {
    fake.pack.mockResolvedValue({ ok: false, error: 'notOnJob' });
    packable();
    await openPack('Sara Al Qahtani');
    await userEvent.type(
      within(preview()).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
      'Shortlist for the hiring decision',
    );
    await userEvent.click(within(preview()).getByRole('button', { name: 'Add 1 to the pack' }));
    expect(within(preview()).getByRole('alert').textContent).toContain(
      'This candidate has not applied to this job. Nothing was changed.',
    );
    expect(fake.refresh).not.toHaveBeenCalled();
  });
});

// While a dialog is open the page behind it is inert, so no user can open a second preview; the state still allows one
// at a time, so the test fires the other opener directly (fireEvent ignores the inert page) to prove it.
// The dialog hides the page with aria-hidden, which blanks the bar's name: find it by its hook.
const barBehindDialog = () => document.querySelector<HTMLElement>('[data-bulk-bar]') ?? screen.getByText('no bulk bar');
const pressBehindDialog = (name: string) =>
  fireEvent.click(
    within(barBehindDialog()).getByRole('button', {
      name,
      hidden: true,
    }),
  );
describe('One preview at a time (AIV-P2-010)', () => {
  // SAFETY: mutation check: dropped the onCancel of the other preview in RankingTable’s onPreview -> this test failed (2 previews)
  it('opening one bulk preview closes the other, so only one Confirm shows', async () => {
    packable(nine, [], ['chooseForInterview', 'addToPack']);
    await pick('Sara Al Qahtani');
    pressBehindDialog('Choose for interview');
    pressBehindDialog('Add to decision pack');
    expect(screen.getAllByRole('dialog', { name: /^Preview: / })).toHaveLength(1);
    expect(preview().textContent).toContain('decision pack');
    pressBehindDialog('Choose for interview');
    expect(screen.getAllByRole('dialog', { name: /^Preview: / })).toHaveLength(1);
    expect(preview().textContent).toContain('chosen for interview');
  });
});

describe('Scenario: The preview dialog takes focus (AIV-P1-165)', () => {
  // The old "pressed again brings the card back into view" cannot happen: the open dialog covers the page. Closing and
  // returning focus to the opener is the outline below.
  for (const action of ['Choose for interview', 'Add to decision pack'])
    it(`"${action}" opens a dialog with focus on its Cancel button`, async () => {
      packable(nine, [], ['chooseForInterview', 'addToPack']);
      await pick('Sara Al Qahtani');
      await userEvent.click(within(bar()).getByRole('button', { name: action }));
      expect(document.activeElement).toBe(within(preview()).getByRole('button', { name: 'Cancel' }));
      expect(preview().textContent).toContain('Sara Al Qahtani');
    });
});

describe('Scenario Outline: Cancelling a bulk preview returns focus to its opener (AIV-P1-168)', () => {
  for (const [action, key] of [
    ['Choose for interview', '{Escape}'],
    ['Add to decision pack', 'Cancel'],
  ] as const)
    it(`"${action}" cancelled with ${key}`, async () => {
      packable(nine, [], ['chooseForInterview', 'addToPack']);
      await pick('Sara Al Qahtani');
      const opener = within(bar()).getByRole('button', { name: action });
      opener.focus();
      await userEvent.keyboard('{Enter}');
      expect(preview().contains(document.activeElement)).toBe(true);
      if (key === 'Cancel') within(preview()).getByRole('button', { name: 'Cancel' }).focus();
      await userEvent.keyboard(key === 'Cancel' ? '{Enter}' : key);
      expect(screen.queryByRole('dialog', { name: /^Preview: / })).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
});

// AIV-P1-477: the pack is findable from a row too, through the same preview as the bulk bar.
describe('Scenario: Add one person to a pack from the ranking row', () => {
  it('opens "Preview: add 1 candidate to a decision pack" and changes nothing until confirmed', async () => {
    packable();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Sara Al Qahtani' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add Sara Al Qahtani to a decision pack' }));
    expect(within(preview()).getByRole('heading').textContent).toBe('Preview: add 1 candidate to a decision pack');
    expect(fake.pack).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped Menu's onCloseAutoFocus and trigger focus (AIV-P1-672) -> this test failed (focus left the preview)
  it('by keyboard: focus moves into the preview and stays; Cancel returns it to "More actions" (AIV-P1-168)', async () => {
    packable();
    const menu = screen.getByRole('button', { name: 'More actions for Sara Al Qahtani' });
    menu.focus();
    await userEvent.keyboard('{Enter}');
    screen.getByRole('menuitem', { name: 'Add Sara Al Qahtani to a decision pack' }).focus();
    await userEvent.keyboard('{Enter}');
    // Radix returns focus a tick after the menu closes: wait it out before checking focus is still in the preview.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(preview().contains(document.activeElement)).toBe(true);
    within(preview()).getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(menu);
  });
});

describe('Scenario: No selection (AIV-P2-010)', () => {
  it('offers "Add to decision pack" only once someone is selected', async () => {
    packable();
    expect(screen.queryByRole('button', { name: 'Add to decision pack' })).toBeNull();
    await pick('Sara Al Qahtani');
    expect(within(bar()).getByRole('button', { name: 'Add to decision pack' })).toBeTruthy();
  });
});

describe('Feature: CV reading status (AIV-P1-165 §7)', () => {
  it('each row says its own status with an icon and a word, and "Unnamed applicant" over the file name', () => {
    showRanking(six);
    expect(bodyRows()[0]?.textContent).toMatch(/up to 84/);
    const lines = within(notAssessed()).getAllByRole('row');
    expect(lines.map((item) => statusOf(item)?.textContent)).toEqual([
      'Reading the CV…',
      'This CV could not be read.',
      'We could not read this CV. Try again.',
      'Waiting for tomorrow’s AI allowance',
      'Assessing the evidence…',
    ]);
    // An icon beside every word: colour never says it alone.
    for (const item of lines) expect(statusOf(item)?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    // AIV-P1-172 "An unread CV does not show its file name as the person’s name": the file name is the secondary line.
    const [first] = screen.getAllByRole('link', { name: 'Unnamed applicant' });
    expect(first?.parentElement?.nextElementSibling?.textContent).toBe('cv-a.pdf');
    expect(screen.queryByRole('link', { name: 'cv-a.pdf' })).toBeNull();
    // The file name is on the page only, never in an address.
    for (const link of screen.getAllByRole('link')) expect(link.getAttribute('href')).not.toMatch(/cv-[a-f]\.pdf/);
    expect(screen.queryByText('Not yet scored')).toBeNull();
  });

  it('a CV the content filter refused says a person should read it, with an icon and no "Try again" (AIV-P1-136)', () => {
    showRanking([unscored(7, { state: 'refused', retry: null }, 'cv-g.pdf')]);
    const cell = statusOf(within(notAssessed()).getByRole('row'));
    expect(cell?.textContent).toBe(
      'Not read automatically: the AI declined to read this CV. Open the CV and review it yourself.',
    );
    expect(cell?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  });

  it('an assessment the content filter refused says so plainly, with an icon and no "Try again" (AIV-P1-167)', () => {
    showRanking([unscored(8, { state: 'notAssessedRefused', retry: null }, 'cv-h.pdf')]);
    const cell = statusOf(within(notAssessed()).getByRole('row'));
    expect(cell?.textContent).toBe(
      'Not assessed automatically: the AI declined to read this candidate’s evidence. Open the evidence and review it yourself.',
    );
    expect(cell?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  });

  it('the footer counts the assessed, the line under it the rest, and "Assessing N CVs" those read or assessed', () => {
    showRanking(six);
    expect(screen.getByText(/^Showing 1 of 1$/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /^5 not assessed yet/ })).toBeTruthy();
    expect(screen.getByText('Assessing 2 CVs')).toBeTruthy();
    cleanup();
    showRanking(six.slice(0, 1));
    expect(screen.queryByText(/^Assessing/)).toBeNull();
  });

  it('"Try again" re-runs that CV only, then refreshes the page', async () => {
    fake.retry.mockResolvedValueOnce({ ok: true });
    showRanking(six);
    await userEvent.click(screen.getByRole('button', { name: 'Try again for Unnamed applicant, cv-c.pdf' }));
    expect(fake.retry).toHaveBeenCalledWith({ kind: 'cv', sourceId: SOURCE, jobId: JOB });
    expect(fake.refresh).toHaveBeenCalled();
  });

  // mutation check: set `queued` on every result, not only an ok one -> this test failed (a refusal said "Assessing")
  it('"Re-assess" on a scored row re-runs that candidate for the job, says so and keeps refreshing (owner, 30 Nov)', async () => {
    const reassess = { kind: 'reassess' as const, candidateId: 'p1', jobId: JOB };
    const rows = [{ ...nine[0], reassess } as CandidateRow, nine[1] as CandidateRow];
    fake.retry.mockResolvedValueOnce({ ok: false, error: 'refused' });
    showRanking(rows);
    // AIV-P1-332: in each row's "More actions" menu; only the row the server gave the action offers it.
    expect(screen.queryByRole('button', { name: 'More actions for Arjun Menon' })).toBeNull();
    const menu = screen.getByRole('button', { name: 'More actions for Sara Al Qahtani' });
    // AIV-P1-332 "Re-assess lives in a row menu": the menu's tooltip names it.
    menu.focus();
    expect((await screen.findByRole('tooltip')).textContent).toContain('Re-assess');
    await userEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Re-assess Sara Al Qahtani’s evidence' }));
    expect(fake.retry).toHaveBeenCalledWith(reassess);
    // The choice closes the menu and returns focus to its button.
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
    expect(await screen.findByText('This could not be re-assessed. Reload the page.')).toBeTruthy();
    expect(screen.queryByText(/^Assessing the evidence again/)).toBeNull();

    fake.retry.mockResolvedValueOnce({ ok: true });
    await userEvent.keyboard('{Enter}');
    screen.getByRole('menuitem', { name: 'Re-assess Sara Al Qahtani’s evidence' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText(/^Assessing the evidence again/)).toBeTruthy();
    // The score stays where it was until the new assessment lands.
    expect(within(table()).getByRole('img', { name: /^68 of 100 backed by evidence/ })).toBeTruthy();
  });

  // mutation check: useLiveRefresh(false) in useCvRetryController -> this test failed (no refresh after re-assess);
  // compared nothing with `scoredAt` -> this test failed (the line stayed after the new score)
  it('after "Re-assess" the page refreshes itself until the new score lands, then the line goes and it stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const before = { ...nine[0], reassess: { kind: 'reassess', candidateId: 'p1', jobId: JOB } } as CandidateRow;
      fake.retry.mockResolvedValueOnce({ ok: true });
      const view = showRanking([before]);
      await user.click(screen.getByRole('button', { name: 'More actions for Sara Al Qahtani' }));
      await user.click(screen.getByRole('menuitem', { name: 'Re-assess Sara Al Qahtani’s evidence' }));
      expect(await screen.findByText(/^Assessing the evidence again/)).toBeTruthy();
      fake.refresh.mockClear();
      act(() => vi.advanceTimersByTime(5000));
      // At least once: the clock also moves with real time, so a loaded runner may tick twice.
      expect(fake.refresh).toHaveBeenCalled();

      const after = {
        ...before,
        score: before.score && { ...before.score, assessedAt: new Date('2026-11-30T08:00Z') },
      };
      view.rerender(
        <IntlProvider {...intl}>
          <Ranking
            canSendEvidence
            followUpPolicy={POLICY}
            jobId={JOB}
            awaitingRubric={false}
            rows={[after]}
            bulkActions={[]}
          />
        </IntlProvider>,
      );
      expect(screen.queryByText(/^Assessing the evidence again/)).toBeNull();
      fake.refresh.mockClear();
      act(() => vi.advanceTimersByTime(20_000));
      expect(fake.refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // AIV-P1-260: a re-assess with no new evidence stores no new score, so the row’s score time never changes.
  // mutation check: waited LIVE_REFRESH_LIMIT_MS instead of REASSESS_WAIT_MS -> this test failed (the line stayed)
  it('after "Re-assess" with nothing new, the line goes after REASSESS_WAIT_MS and the page stops refreshing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const row = { ...nine[0], reassess: { kind: 'reassess', candidateId: 'p1', jobId: JOB } } as CandidateRow;
      fake.retry.mockResolvedValueOnce({ ok: true });
      showRanking([row]);
      await user.click(screen.getByRole('button', { name: 'More actions for Sara Al Qahtani' }));
      await user.click(screen.getByRole('menuitem', { name: 'Re-assess Sara Al Qahtani’s evidence' }));
      expect(await screen.findByText(/^Assessing the evidence again/)).toBeTruthy();
      act(() => vi.advanceTimersByTime(REASSESS_WAIT_MS));
      expect(screen.queryByText(/^Assessing the evidence again/)).toBeNull();
      fake.refresh.mockClear();
      act(() => vi.advanceTimersByTime(20_000));
      expect(fake.refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // mutation check: useLiveRefresh(true) -> this test failed (refreshed with nothing in progress); useLiveRefresh(false) ->
  // this test failed (no refresh)
  // SAFETY: mutation check: dropped the read after the last score -> this test failed (no refresh)
  it('AIV-P1-782: once the last is assessed the page is read once more, so the header agrees, and the stage reads "Assessed"', () => {
    const last = { ...scoredRow(2, 'Arjun Menon', 62, 80, []), stage: 'assessing' as const };
    const { rerender } = render(rankingPage([unscored(2, { state: 'assessing', retry: null }, 'cv-a.pdf')]));
    expect(fake.refresh).not.toHaveBeenCalled();
    rerender(rankingPage([last]));
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    rerender(rankingPage([last]));
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    expect(bodyRows()[0]?.textContent).toContain('Assessed');
    expect(bodyRows()[0]?.textContent).not.toContain('Assessing');
  });

  it('AIV-P1-782: someone chosen with nothing to assess is listed, counted nowhere as assessed, and said so', () => {
    const chosen = { ...unscored(2, { state: 'noCv', retry: null }, ''), name: 'Priya Nair', fileName: undefined };
    showRanking([
      scoredRow(1, 'Sara Al Qahtani', 68, 84, []),
      { ...chosen, stage: 'interview', noEvidence: true, uncounted: true } as never,
      unscored(3, { state: 'reading', retry: null }, 'cv-a.pdf'),
    ]);
    expect(bodyRows()).toHaveLength(2);
    expect(screen.getByRole('heading', { name: '1 assessed for this job, highest first' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All 1' })).toBeTruthy();
    // Sara's own suggestion; Priya's is not added to it.
    expect(screen.getByRole('radio', { name: 'Needs evidence 1' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2 not assessed yet' })).toBeTruthy();
    expect(screen.getByText('1 of them is in the list above, already chosen or in a shortlist.')).toBeTruthy();
    expect(screen.getByText('1 of 3')).toBeTruthy();
  });

  it('AIV-P1-782: someone with no CV gets "Add CV" on the job’s Add CVs page; equal scores say which comes first', () => {
    showRanking([
      scoredRow(1, 'Sara Al Qahtani', 68, 90, []),
      scoredRow(2, 'Arjun Menon', 68, 84, []),
      {
        ...unscored(3, { state: 'noCv', retry: null }, ''),
        name: 'Rana Malik',
        fileName: undefined,
        addCv: true,
      } as never,
    ]);
    expect(screen.getByRole('link', { name: 'Add CV: Rana Malik' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/import`,
    );
    expect(screen.queryByRole('button', { name: /Assess fully/ })).toBeNull();
    expect(
      screen.getByText('When two scores backed by evidence are equal, the higher “up to” score comes first.'),
    ).toBeTruthy();
  });

  it('refreshes itself every few seconds while any CV is read or assessed, and stops when none is', () => {
    vi.useFakeTimers();
    try {
      showRanking(six);
      vi.advanceTimersByTime(5000);
      expect(fake.refresh).toHaveBeenCalledTimes(1);
      cleanup();
      fake.refresh.mockClear();
      showRanking(six.filter((row) => row.cv?.state !== 'reading' && row.cv?.state !== 'assessing'));
      vi.advanceTimersByTime(20_000);
      expect(fake.refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // mutation check: dropped the clearInterval at the limit -> this test failed (refreshed 300 times, not 180)
  it('stops refreshing itself after 15 minutes, so a stuck CV does not reload the ranking forever', () => {
    vi.useFakeTimers();
    try {
      showRanking(six);
      vi.advanceTimersByTime(25 * 60_000);
      expect(fake.refresh).toHaveBeenCalledTimes((15 * 60_000) / 5000);
    } finally {
      vi.useRealTimers();
    }
  });
});

// AIV-P1-277: CV-only candidates told apart honestly: everyone backed 0, in two shared bands as toCandidateRows hands
// them over (rank is the band’s first position, tiedTo its last).
const cvOnly = (n: number, name: string, upTo: number, from: number, to: number): CandidateRow => {
  const row = scoredRow(n, name, 0, upTo, []);
  return { ...row, score: row.score && { ...row.score, rank: from, tiedTo: to } };
};
const tiedBands = (first = 1) => [
  cvOnly(1, 'Sneha Iyer', 27, first, first + 1),
  cvOnly(2, 'Hessa Al Mazrouei', 23, first, first + 1),
  cvOnly(3, 'Lukas Schmidt', 12, first + 2, first + 3),
  cvOnly(4, 'Paolo Garcia', 15, first + 2, first + 3),
];

// Ranking redesign: one review table holds what R-Ranking 5.1's ranked list did; its rows in rank order.
const rankedRows = () => bodyRows();
// The name link's last text: the avatar's initials before it are decorative.
const rankedNames = () => rankedRows().map((row) => row.querySelector('a')?.lastChild?.textContent);
const ringOf = (i: number) =>
  within(rankedRows()[i] as HTMLElement)
    .getAllByRole('img')[0]
    ?.getAttribute('aria-label');
const glance = () => screen.getByRole('region', { name: 'At a glance' });

describe('Feature: Tell CV-only candidates apart honestly (AIV-P1-277)', () => {
  it('Scenario: The page says everyone is tied and why; no one shows "#1" alone', () => {
    showRanking(tiedBands());
    expect(screen.getByText(NO_BACKING)).toBeTruthy();
    const cells = bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent);
    // SAFETY: mutation check: RankCell drew the rank on a band row -> this test failed
    expect(cells).toEqual(['', '', '', '']);
    // Hessa (up to 23) and Sneha (27) share a band, so Hessa reads first; each shows its exact figure (AIV-P1-488).
    expect(bodyRows()[0]?.textContent).toContain('up to 23 if claims hold');
    expect(bodyRows()[0]?.textContent).not.toMatch(/up to \d+–\d+/);
    // The summary names no leader.
    expect(screen.getByRole('heading', { level: 2, name: /No candidate has an evidence-backed lead$/ })).toBeTruthy();
    expect(screen.queryByText(/leads on backed evidence/)).toBeNull();
    expect(ringOf(0)).toContain('up to 23 if claims hold');
  });

  it('Scenario: While nobody is backed, "Request evidence" asks them all and opens a preview that sends nothing', async () => {
    fake.openRequest.mockImplementation(drafted);
    requestable(true, tiedBands());
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from 4 who need it' }));
    const card = await screen.findByRole('dialog', { name: 'Preview: evidence requests to 4 people' });
    expect(within(card).getByText('Not sent yet')).toBeTruthy();
    expect(fake.openRequest.mock.calls.map(([input]) => input.candidateId)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(fake.sendRequests).not.toHaveBeenCalled();
  });

  it('a claims-only candidate alone in the top band has no number either; no "Compare top 3"', () => {
    const alone = scoredRow(5, 'Youssef Aziz', 0, 38, []);
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={[{ ...alone, score: alone.score && { ...alone.score, rank: 1 } }, ...tiedBands(2)]}
          bulkActions={['compare']}
        />
      </IntlProvider>,
    );
    expect(bodyRows().map((row) => within(row).getAllByRole('cell')[1]?.textContent)).toEqual(['', '', '', '', '']);
    expect(rankedRows()[0]?.textContent).not.toContain('#1');
    expect(screen.queryByRole('link', { name: 'Compare top 3' })).toBeNull();
  });

  it('with more than ten, "Request evidence from the first 10" previews the first ten in rank order', async () => {
    fake.openRequest.mockImplementation(drafted);
    const twelve = Array.from({ length: 12 }, (_, i) => cvOnly(i + 1, `Candidate ${i + 1}`, 25, 1, 12));
    requestable(true, twelve);
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from the first 10 of 12 who need it' }));
    await screen.findByRole('dialog', { name: 'Preview: evidence requests to 10 people' });
    expect(fake.openRequest.mock.calls.map(([input]) => input.candidateId)).toEqual(
      twelve.slice(0, 10).map((row) => row.personId),
    );
  });

  it('the choose preview states a claims-only row’s exact "up to", never a range', async () => {
    choosable(tiedBands());
    await pick('Sneha Iyer');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Choose for interview' }));
    expect(preview().textContent).toContain('up to 27 if claims hold');
    expect(preview().textContent).not.toMatch(/up to \d+–\d+/);
  });

  it('the skills count reads the scored rows first, the rubric only while nobody is scored', () => {
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={tiedBands()}
          bulkActions={[]}
          competencies={['A', 'B', 'C', 'D', 'E', 'F', 'G']}
        />
      </IntlProvider>,
    );
    expect(glance().textContent).toContain('All read against the 6 competencies');
  });

  it('a member who may not request evidence gets no "Request evidence" button', () => {
    showRanking(tiedBands());
    expect(screen.queryByRole('button', { name: /^Request evidence/ })).toBeNull();
  });

  it('Scenario: "How sure are we" reads 0 % backed while only claims stand, with its basis', () => {
    showRanking(tiedBands());
    expect(glance().textContent).toContain('Score points backed0%');
    // One basis for the four figures (AGENTS.md 1.7).
    expect(within(glance()).getAllByText('Observed')).toHaveLength(1);
  });

  it('Scenario: Skills count while assessing reads the approved rubric, never 0', () => {
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={six.slice(1)}
          bulkActions={[]}
          competencies={[
            'Test frameworks',
            'CI test runs',
            'API and SQL',
            'Test data',
            'Automated test suites',
            'Performance testing',
            'Accessibility testing',
          ]}
        />
      </IntlProvider>,
    );
    // AIV-P1-468: the rubric's count while nobody's CV is read yet, and never "All read".
    expect(glance().textContent).toContain('of 5 read against the 7 competencies');
  });

  it('Scenario: One backed candidate leads as the top pick, and the others stay listed in their bands', () => {
    const youssef = scoredRow(9, 'Youssef Aziz', 31, 40, []);
    showRanking([{ ...youssef, score: youssef.score && { ...youssef.score, rank: 1 } }, ...tiedBands(2)]);
    expect(rankedNames()).toEqual(['Youssef Aziz', 'Hessa Al Mazrouei', 'Sneha Iyer', 'Lukas Schmidt', 'Paolo Garcia']);
    expect(screen.getByRole('heading', { level: 2, name: 'Youssef Aziz leads on backed evidence' })).toBeTruthy();
    expect(bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['1', '', '', '', '']);
    expect(screen.queryByText(NO_BACKING)).toBeNull();
  });
});

// AIV-P1-263: Results in Simple mode, the Gherkin’s page scenarios on the rendered page. The browser scenarios (axe,
// both themes) are in tests/e2e. Synthetic cast only.
const skill = (name: string, proven: number, claimed: number, levelNeeded: number, weightPercent: number) => ({
  name,
  proven,
  claimed,
  levelNeeded,
  weightPercent,
  points: 0,
});
const simpleRow = (n: number, name: string, backed: number, verified: number, api: number): CandidateRow => {
  const row = scoredRow(n, name, backed, backed + 10, ['Test data']);
  return {
    ...row,
    score: {
      ...(row.score as NonNullable<CandidateRow['score']>),
      verifiedScore: verified,
      skills: [skill('Automated test suites', 4, 4, 4, 14), skill('API and SQL', api, api, 3, 9)],
    },
  };
};

// The page for a member who may ask the assistant (the shell provides useAskAssistant).
const withAssistant = (rows: CandidateRow[], ask = vi.fn()) =>
  render(
    <IntlProvider {...intl}>
      <AskAssistantProvider value={ask}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={rows}
          bulkActions={[]}
        />
      </AskAssistantProvider>
    </IntlProvider>,
  );

describe('Feature: Results in Simple mode, laid out as R-Ranking 5.1 (AIV-P1-263, AIV-P1-510)', () => {
  // Verified shares 72%, 56%, 52%, 49%, 41%, 14%: 3 Interview, 2 Verify first, 1 Needs evidence.
  const qa = [
    simpleRow(1, 'Priya Nair', 82, 59, 3),
    simpleRow(2, 'Daniel Novak', 75, 42, 2),
    simpleRow(3, 'Hessa Al Mazrouei', 75, 39, 4),
    simpleRow(4, 'Fatima Al Hammadi', 75, 37, 3),
    simpleRow(5, 'Anjali Iyer', 64, 26, 3),
    simpleRow(6, 'Karim Nasser', 28, 4, 1),
  ];

  it('Scenario: The page draws the head, the Kpis and everyone in rank order', async () => {
    showRanking(qa);
    // The headline names the top pick only when strictly ahead on backed evidence.
    expect(screen.getByRole('heading', { level: 2, name: 'Priya Nair leads on backed evidence' })).toBeTruthy();
    expect(
      screen.getByText(
        'Ranked by the score backed by evidence: inspected work and interview ratings count. A claim counts 0.',
      ),
    ).toBeTruthy();
    // No assistant for this member (no provider): no strip.
    expect(screen.queryByText('Show a job’s ranking')).toBeNull();
    expect(glance().textContent).toContain('Candidates assessed6 of 6');
    expect(glance().textContent).toContain('Ready to interview3');
    expect(glance().textContent).toContain('Open claims0');
    // (82 + 75 + 75 + 75 + 64 + 28) backed of (92 + 85 + 85 + 85 + 74 + 38) possible.
    expect(glance().textContent).toContain('Score points backed87%');
    expect(rankedNames()).toEqual([
      'Priya Nair',
      'Daniel Novak',
      'Hessa Al Mazrouei',
      'Fatima Al Hammadi',
      'Anjali Iyer',
      'Karim Nasser',
    ]);
    const [priya] = rankedRows();
    expect(priya?.textContent).toContain('4 of 6');
    expect(ringOf(0)).toBe('82 of 100 backed by evidence · up to 92 if claims hold');
    // The lowest ranked stays listed, its gap a step to close: "Request evidence" in its menu, never a rejection (AGENTS.md 1.6).
    cleanup();
    requestable(true, qa);
    await openMenu('Karim Nasser');
    expect(screen.getByRole('menuitem', { name: 'Request evidence, Karim Nasser' })).toBeTruthy();
    expect(screen.queryByText(/Unlikely fit/)).toBeNull();
  });

  it('Scenario: The assistant strip asks Credalent the chosen question, for a member who may ask', async () => {
    const ask = vi.fn();
    withAssistant(qa, ask);
    expect(screen.getByText('Show a job’s ranking')).toBeTruthy();
    expect(screen.getByText('Choose a candidate for interview')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Why is Priya Nair ahead of Daniel Novak?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Who needs one more piece of evidence?' }));
    expect(ask).toHaveBeenCalledWith('Who needs one more piece of evidence?');
  });

  // SAFETY: mutation check: offered "ahead" whenever two rows were scored -> this test failed (the tied pairs).
  it('never asks why one is ahead of a tie: claims-only bands or equal backed scores', () => {
    withAssistant(tiedBands());
    expect(screen.queryByRole('button', { name: /ahead of/ })).toBeNull();
    cleanup();
    withAssistant([simpleRow(1, 'Daniel Novak', 75, 42, 2), simpleRow(2, 'Hessa Al Mazrouei', 75, 39, 4)]);
    expect(screen.queryByRole('button', { name: /ahead of/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Who needs one more piece of evidence?' })).toBeTruthy();
  });

  it('with the choose preview open, the head holds no primary button: the preview’s Confirm is', async () => {
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          jobTitle="QA Automation Engineer"
          awaitingRubric={false}
          rows={qa}
          bulkActions={['requestEvidence', 'chooseForInterview', 'compare']}
        />
      </IntlProvider>,
    );
    const request = screen.getByRole('button', { name: 'Request evidence from 1 who needs it' });
    expect(request.className).toContain('bg-action');
    await openMenu('Priya Nair');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Choose for interview, Priya Nair' }));
    await screen.findByRole('dialog', { name: /^Preview: / });
    expect(request.className).not.toContain('bg-action');
    expect(screen.getByRole('link', { name: 'Compare top 3', hidden: true }).className).not.toContain('bg-action');
  });

  it('names no top pick on a tie', () => {
    showRanking([simpleRow(1, 'Daniel Novak', 75, 42, 2), simpleRow(2, 'Hessa Al Mazrouei', 75, 39, 4)]);
    expect(screen.getByRole('heading', { level: 2, name: 'Tied at the top on backed evidence' })).toBeTruthy();
    expect(screen.queryByText(/leads on backed evidence/)).toBeNull();
  });

  it('Scenario: Filtering by a bucket orders attention and hides no one', async () => {
    showRanking(qa);
    await userEvent.click(screen.getByRole('radio', { name: /^Verify first/ }));
    expect(bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['4', '5']);
    expect(bodyRows()[0]?.textContent).toContain('Fatima Al Hammadi');
    await userEvent.click(screen.getByRole('radio', { name: /^All/ }));
    expect(bodyRows()).toHaveLength(6);
  });

  it('Scenario: A row’s details open from its arrow by keyboard', async () => {
    showRanking(qa);
    // The row's arrow opens its details, by keyboard too.
    const priyaMenu = within(table()).getByRole('button', { name: 'Details for Priya Nair' });
    priyaMenu.focus();
    await userEvent.keyboard('{Enter}');
    const summary = priyaMenu.closest('tr');
    const panel = screen.getByRole('link', { name: 'Open profile, Priya Nair' }).closest('td');
    expect(panel?.parentElement).toBe(summary?.nextElementSibling);
    expect(panel?.colSpan).toBe(summary?.cells.length);
    const menu = within(table()).getByRole('button', { name: 'Details for Daniel Novak' });
    menu.focus();
    await userEvent.keyboard('{Enter}');
    // One open at a time.
    expect(summary?.nextElementSibling).not.toBe(panel?.parentElement);
    const daniel = rankedRows()[1] as HTMLElement;
    const tags = within(daniel.nextElementSibling as HTMLElement).getByRole('list', { name: 'Competencies' });
    expect(tags.textContent).toMatch(/API and SQL \d+ of \d+ backed/);
    // No candidate name in any link the page builds (AGENTS.md 1.2).
    for (const link of screen.getAllByRole('link')) expect(link.getAttribute('href')).not.toMatch(/Priya|Daniel/);
  });

  it('Scenario: "Choose for interview" changes nothing until a person confirms', async () => {
    showRanking(qa, false, ['chooseForInterview']);
    await openMenu('Priya Nair');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Choose for interview, Priya Nair' }));
    expect((await screen.findByRole('dialog', { name: /^Preview: / })).textContent).toContain(
      'Nothing changes until you confirm.',
    );
    expect(fake.choose).not.toHaveBeenCalled();
  });

  it('Scenario: no one assessed yet shows the counts at 0 and the backed share as not yet available', () => {
    showRanking(six.slice(1));
    expect(glance().textContent).toContain('Candidates assessed0');
    expect(glance().textContent).toContain('Score points backed—Not yet available');
    expect(screen.getByRole('heading', { level: 2, name: 'No one is assessed yet' })).toBeTruthy();
    expect(within(table()).getByText('No one is assessed for this job yet.')).toBeTruthy();
  });
});

// AIV-P1-332: "No action available" and "Keyboard and screen reader" on the ranking.
describe('Feature: Every row says what to do next (AIV-P1-332)', () => {
  // AIV-P1-685: the next step is the first item of the row's menu, never a button or column of its own.
  it('holds the next step in the row menu; the row has no such button, and no step means no such item', async () => {
    requestable(true, [scoredRow(1, 'Maria Santos', 20, 40, [])]);
    expect(within(table()).queryByRole('columnheader', { name: 'Next action' })).toBeNull();
    expect(within(table()).queryByRole('button', { name: /^Request evidence/ })).toBeNull();
    await openMenu('Maria Santos');
    expect(screen.getAllByRole('menuitem')[0]?.textContent).toBe('Request evidence');
    await userEvent.keyboard('{Escape}');
    cleanup();
    const [sara] = nine;
    showRanking([{ ...(sara as CandidateRow), stage: 'not_advanced' }]);
    expect(screen.queryByRole('button', { name: 'More actions for Sara Al Qahtani' })).toBeNull();
  });

  // AIV-P1-692: the arrow opens the details and closes them again, and the menu offers no second way.
  it('opens and closes a row’s details from its arrow, which says whether it is open', async () => {
    showRanking([scoredRow(1, 'Maria Santos', 20, 40, [])]);
    const arrow = within(table()).getByRole('button', { name: 'Details for Maria Santos' });
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    await showDetails('Maria Santos');
    expect(arrow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: 'Open profile, Maria Santos' })).toBeTruthy();
    await showDetails('Maria Santos');
    expect(screen.queryByRole('link', { name: 'Open profile, Maria Santos' })).toBeNull();
  });

  // AIV-P1-325 with AIV-P1-322 and AIV-P1-332: assessed, but no evidence to score.
  // SAFETY: mutation check: assessedRows counted only scored rows -> this test failed ("8 assessed", Tarek under the table)
  it('someone assessed with no evidence is in the table and the one count, has no menu, and asks for evidence first', async () => {
    fake.openRequest.mockImplementation(drafted);
    const tarek: CandidateRow = {
      id: 'a10',
      personId: 'p10',
      name: 'Tarek Mansour',
      stage: 'new',
      score: null,
      noEvidence: true,
    };
    requestable(true, [...nine.slice(0, 8), tarek, ...nine.slice(8)]);
    expect(screen.getByRole('heading', { name: '9 assessed for this job, highest first' })).toBeTruthy();
    expect(screen.getByText('Showing 9 of 9')).toBeTruthy();
    const row = bodyRows().find((r) => r.textContent?.includes('Tarek Mansour')) as HTMLElement;
    expect(row.textContent).toContain('Not yet scored');
    // AIV-P1-685: the step is in the row's menu, and there is no arrow (nothing is scored).
    expect(notAssessed().textContent).not.toContain('Tarek Mansour');
    await userEvent.click(within(row).getByRole('button', { name: 'More actions for Tarek Mansour' }));
    expect(within(row).queryByRole('button', { name: /^Details for / })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Request evidence, Tarek Mansour' }));
    expect(await screen.findByRole('dialog', { name: 'Preview: evidence request to Tarek Mansour' })).toBeTruthy();
    expect(fake.sendRequests).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: nextCell given no onInvite (the step read as words, opening nothing) -> this test failed
  it('Scenario: A state change is previewed: "Choose for interview" for Priya opens the preview, nothing is sent', async () => {
    const priya = scoredRow(1, 'Priya Nair', 82, 92, []);
    showRanking(
      [{ ...priya, score: { ...(priya.score as NonNullable<CandidateRow['score']>), verifiedScore: 59 } }],
      false,
      ['chooseForInterview'],
    );
    await openMenu('Priya Nair');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Choose for interview, Priya Nair' }));
    expect(await screen.findByRole('dialog', { name: /^Preview: / })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: /^Preview: / }).textContent).toContain('Priya Nair');
    expect(fake.choose).not.toHaveBeenCalled();
  });

  // The menu's own Tab rule is proven in packages/ui/src/Menu.test.tsx (AIV-P1-672).
  it('Tab past the open menu closes it', async () => {
    requestable(true, nine.slice(0, 2));
    await userEvent.click(within(table()).getByRole('button', { name: 'More actions for Sara Al Qahtani' }));
    expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the row menu is a named button with a tooltip; Escape closes it and returns focus', async () => {
    requestable(true, nine);
    const menu = within(table()).getByRole('button', { name: 'More actions for Sara Al Qahtani' });
    menu.focus();
    expect(await screen.findByRole('tooltip')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    screen.getAllByRole('menuitem')[0]?.focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menu);
  });
});

const names = () => rankedNames();

// AIV-P1-496: filters and sort in the address, sortable headers, one empty message.
describe('Feature: The ranking keeps my filters and sorts by column (AIV-P1-496)', () => {
  it('Scenario: Refresh keeps filters and sort: the address holds them and a fresh page reads them', async () => {
    showRanking(nine);
    await chooseOption(
      userEvent,
      screen.getByRole('combobox', { name: 'Missing evidence' }),
      'Retrieval and evaluation',
    );
    await userEvent.click(within(table()).getByRole('button', { name: 'Candidate' }));
    expect(new URLSearchParams(window.location.search).get('missing')).toBe('Retrieval and evaluation');
    expect(new URLSearchParams(window.location.search).get('sort')).toBe('candidate');
    cleanup();
    forgetSearches();
    showRanking(nine);
    expect(screen.getByRole('combobox', { name: 'Missing evidence' }).textContent).toBe('Retrieval and evaluation');
    expect(names()).toEqual(['Arjun Menon', 'Huda Al Mansoori']);
    expect(within(table()).getByRole('columnheader', { name: 'Candidate' }).getAttribute('aria-sort')).toBe(
      'ascending',
    );
  });

  it('Scenario: Back from a profile keeps the search, which never reaches the address', async () => {
    showRanking(nine);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'priya');
    // SAFETY: mutation check: write the query into the address -> this assertion failed (a name in the URL, AGENTS.md 1.2)
    expect(window.location.href).not.toMatch(/priya/i);
    expect(JSON.stringify({ ...window.sessionStorage, ...window.localStorage })).not.toMatch(/priya/i);
    cleanup();
    showRanking(nine);
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search candidates' }).value).toBe('priya');
    expect(names()).toEqual(['Priya Nair']);
  });

  it('Scenario: Columns are sortable with aria-sort', async () => {
    showRanking(nine);
    const header = (name: string) => within(table()).getByRole('columnheader', { name });
    expect(header('Score').getAttribute('aria-sort')).toBe('descending');
    await userEvent.click(screen.getByText('Columns'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Up to' }));
    await userEvent.click(within(table()).getByRole('button', { name: 'Up toObserved' }));
    expect(header('Up toObserved').getAttribute('aria-sort')).toBe('descending');
    expect(header('Score').getAttribute('aria-sort')).toBeNull();
    // Highest ceiling first: Sara 84, Huda 82, Arjun 76, then the five at 60 in rank order.
    expect(names().slice(0, 4)).toEqual(['Sara Al Qahtani', 'Huda Al Mansoori', 'Arjun Menon', 'Daniel Novak']);
    expect(new URLSearchParams(window.location.search).get('sort')).toBe('-upTo');
    await userEvent.click(within(table()).getByRole('button', { name: 'Up toObserved' }));
    expect(header('Up toObserved').getAttribute('aria-sort')).toBe('ascending');
    // Back on Score, the default, the address is plain again.
    await userEvent.click(within(table()).getByRole('button', { name: 'Score' }));
    expect(header('Score').getAttribute('aria-sort')).toBe('descending');
    expect(new URLSearchParams(window.location.search).has('sort')).toBe(false);
  });

  it('Scenario: One empty message with "Clear filters"', async () => {
    showRanking(nine);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'zzz');
    expect(screen.getAllByText('No candidates match these filters.')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(bodyRows()).toHaveLength(8);
    expect(screen.getByText('Showing 8 of 8')).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search candidates' }).value).toBe('');
  });

  it('Scenario: No misleading "Run first pass" link: a CV still read says so and links nowhere', () => {
    showRanking([scoredRow(1, 'Sara Al Qahtani', 68, 84, []), unscored(2, { state: 'reading', retry: null })]);
    const heading = screen.getByRole('heading', { name: '1 not assessed yet' });
    expect(screen.queryByRole('link', { name: 'Run first pass' })).toBeNull();
    expect(within(heading).queryByRole('link')).toBeNull();
    expect(within(notAssessed()).getByText('Reading the CV…')).toBeTruthy();
  });
});

// AIV-P1-530: the job header draws no "Ranking" heading, so the page draws one in every state.
// SAFETY: mutation check: removed the awaiting-rubric heading -> this test failed
describe('The ranking page always has its heading', () => {
  it.each([
    [true, 'Who is ahead, and how sure are we?'],
    [false, 'No one is assessed yet'],
  ] as const)('awaiting the scoring guide: %s', (awaitingRubric, heading) => {
    showRanking([], awaitingRubric);
    expect(screen.getByRole('heading', { level: 2, name: heading })).toBeTruthy();
  });
});

// AIV-P1-530: the summary's four figures share one basis.
describe('The ranking lines up', () => {
  it('draws the four summary figures in one row, each with its label', () => {
    showRanking([scoredRow(1, 'Sara Al Qahtani', 72, 72, [])]);
    expect(
      within(glance())
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Candidates assessed', 'Ready to interview', 'Open claims', 'Score points backed']);
  });
});

// Ranking redesign (owner-approved, 15 Dec 2026): one review table, its pages and selection scope, honest score states
// and a compact stage comparison. Synthetic cast only (docs/00-product/personas.md).
describe('Feature: One candidate review table (ranking redesign)', () => {
  it('Scenario: Each candidate is listed once: one table, no second ranked list', async () => {
    showRanking(nine);
    expect(screen.getAllByRole('table', { name: 'Ranked candidates' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Sara Al Qahtani' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Youssef Aziz' })).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Ranked candidates' })).toBeNull();
  });

  // SAFETY: mutation check: ScoreCell drew an unscored row as 0 of 100 -> this test failed (a bar on the unassessed)
  it('Scenario: a claims-only candidate, a zero score and a missing assessment look different', () => {
    const claims = scoredRow(1, 'Sneha Iyer', 0, 60, []);
    const zero = scoredRow(2, 'Lukas Schmidt', 0, 0, []);
    const missing: CandidateRow = {
      id: 'a3',
      personId: 'p3',
      name: 'Tarek Mansour',
      stage: 'new',
      score: null,
      noEvidence: true,
    };
    showRanking([claims, zero, missing]);
    const [a, b, c] = bodyRows();
    // A claim is the hatched part only: the backed score is 0 and the claim is named as such (AGENTS.md 1.6).
    expect(
      within(a as HTMLElement)
        .getByRole('img')
        .getAttribute('aria-label'),
    ).toBe('0 of 100 backed by evidence · up to 60 if claims hold');
    expect(
      within(b as HTMLElement)
        .getByRole('img')
        .getAttribute('aria-label'),
    ).toBe('0 of 100 backed by evidence');
    // Not assessed is a dash with "Not yet scored", never 0 or a bar; its gap is the evidence itself.
    expect(within(c as HTMLElement).queryByRole('img')).toBeNull();
    expect(c?.textContent).toContain('Not yet scored—Not yet available');
    expect(c?.textContent).toContain('No evidence yet');
    expect(c?.textContent).not.toContain('0 of 100');
  });

  // SAFETY: mutation check: headline returned 'lead' when every backed score is 0 -> this test failed
  it('Scenario: the headline never implies a larger claim is a stronger candidate', () => {
    showRanking([scoredRow(1, 'Sneha Iyer', 0, 95, []), scoredRow(2, 'Lukas Schmidt', 0, 20, [])]);
    expect(screen.getByRole('heading', { level: 2, name: /No candidate has an evidence-backed lead$/ })).toBeTruthy();
    expect(screen.getByText(NO_BACKING)).toBeTruthy();
    expect(screen.queryByText(/Sneha Iyer leads/)).toBeNull();
  });

  const thirty = Array.from({ length: 30 }, (_, i) =>
    scoredRow(i + 1, `Candidate ${i + 1}`, 60 - i, 80, ['Test data']),
  );

  it('Scenario: the selection keeps rows on other pages, says so, selects every match and clears', async () => {
    requestable(true, thirty);
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText('Showing 1–10 of 30 · 30 assessed')).toBeTruthy();
    await pick('Candidate 1');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
    expect(bodyRows()).toHaveLength(10);
    await pick('Candidate 11');
    expect(within(bar()).getByRole('status').textContent).toBe('2 selected · 1 not shown in the table');
    // Both sit in the bar, which comes after the table and sticks to the foot of the window, so ticking a row never
    // moves the table (AIV-P1-681).
    // SAFETY: mutation check: rendered <Bulk> before the DataTable in RankingTable.tsx -> this test failed
    expect(table().compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(within(bar()).getByRole('button', { name: 'Select all 30 matching' }));
    expect(within(bar()).getByRole('status').textContent).toBe('30 selected · 20 not shown in the table');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    expect(new URLSearchParams(window.location.search).has('selected')).toBe(false);
  });

  it('Scenario: a filter goes back to the first page', async () => {
    requestable(true, thirty);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'Candidate 2');
    // "Candidate 2" and "Candidate 20"–"Candidate 29": eleven, two pages, from the first.
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText('Showing 1–10 of 11 · 30 assessed')).toBeTruthy();
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Previous page' }).disabled).toBe(true);
  });

  // SAFETY: mutation check: the summary's request ignored the selection (asked those needing evidence) -> this test failed
  it('Scenario: bulk and summary "Request evidence" preview exactly the selection, across pages; nothing is sent', async () => {
    fake.openRequest.mockImplementation(drafted);
    requestable(true, thirty);
    await pick('Candidate 2');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await pick('Candidate 12');
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence from the 2 selected candidates' }));
    const first = await screen.findByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    expect(fake.openRequest.mock.calls.map(([input]) => input.candidateId)).toEqual(['p2', 'p12']);
    fake.openRequest.mockClear();
    await userEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Request evidence' }));
    await screen.findByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    expect(fake.openRequest.mock.calls.map(([input]) => input.candidateId)).toEqual(['p2', 'p12']);
    expect(fake.sendRequests).not.toHaveBeenCalled();
  });

  it('Scenario: past ten selected, the summary request is disabled with its reason', async () => {
    requestable(true, thirty);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all 10 shown' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select all 30 matching' }));
    // The summary's and the bulk bar's, both disabled with the reason as their words.
    const buttons = screen.getAllByRole<HTMLButtonElement>('button', {
      name: 'Request evidence from up to 10 at a time',
    });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button.disabled).toBe(true);
  });

  it('Scenario: the details row opens from the row’s arrow, one at a time', async () => {
    showRanking(nine);
    await showDetails('Sara Al Qahtani');
    const panel = bodyRows()[0]?.nextElementSibling as HTMLElement;
    expect(within(panel).getByRole('link', { name: 'Open profile, Sara Al Qahtani' })).toBeTruthy();
    await showDetails('Arjun Menon');
    expect(screen.queryByRole('link', { name: 'Open profile, Sara Al Qahtani' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open profile, Arjun Menon' })).toBeTruthy();
  });

  it('Scenario: no interview data shows one line, not an empty chart; with a completed round the chart is one click away', async () => {
    showRanking(nine);
    expect(screen.getByText(/The stage comparison appears once someone completes an interview round/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Who is ahead at each stage' })).toBeNull();
    cleanup();
    const [sara, ...rest] = nine;
    const interviewed: CandidateRow = {
      ...(sara as CandidateRow),
      interview: { id: 'i1', round: 1, roundName: null, status: 'completed', scheduledAt: null, today: false },
    };
    showRanking([interviewed, ...rest]);
    const summary = screen.getByText('Compare by interview stage');
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false);
    await userEvent.click(summary);
    const chart = screen.getByRole('region', { name: 'Who is ahead at each stage' });
    // The chart follows the table's search.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search candidates' }), 'Sara');
    expect(within(chart).getAllByRole('img', { name: /if claims hold/ })).toHaveLength(1);
  });

  it('Scenario: nobody assessed draws no chart and offers no comparison', () => {
    showRanking([unscored(1, { state: 'reading', retry: null })]);
    expect(screen.queryByText('Compare by interview stage')).toBeNull();
    expect(screen.queryByText(/The stage comparison appears once/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Who is ahead at each stage' })).toBeNull();
    expect(screen.queryByText('No candidates match these filters.')).toBeNull();
  });
});

// AIV-P1-496: one preview and one primary button per view (AGENTS.md 4) with the row's "Assess fully".
const withAssess = () => [
  ...nine,
  { ...unscored(10, { state: 'assessing', retry: null }, 'cv-g.pdf'), assess: { candidateId: 'p10', jobId: JOB } },
];
const renderWithAssess = () =>
  render(
    <IntlProvider {...intl}>
      <Ranking
        canSendEvidence
        followUpPolicy={POLICY}
        jobId={JOB}
        jobTitle="Senior AI Engineer"
        awaitingRubric={false}
        rows={withAssess()}
        bulkActions={['requestEvidence', 'chooseForInterview']}
      />
    </IntlProvider>,
  );
const summaryRequest = () => screen.getByRole('button', { name: /^Request evidence from /, hidden: true });
const assessPreview = () => screen.queryByRole('dialog', { name: /^Assess 1 person fully for this job/ });

describe('Scenario: The Assess fully preview shares the view with the other previews', () => {
  // SAFETY: mutation check: dropped the Assess fully preview from the summary's `primary` -> this test failed
  it('while the Assess fully preview is open, the summary’s "Request evidence" is not primary', async () => {
    renderWithAssess();
    expect(summaryRequest().className).toContain('bg-action');
    await userEvent.click(screen.getByRole('button', { name: /^Assess fully: / }));
    expect(assessPreview()).not.toBeNull();
    expect(summaryRequest().className).not.toContain('bg-action');
  });

  // SAFETY: mutation check: dropped `assess.onCancel()` from the choose preview's opener -> this test failed
  it('opening "Choose for interview" closes the Assess fully preview', async () => {
    fake.choose.mockResolvedValue({ ok: true, chosen: 1 });
    renderWithAssess();
    await userEvent.click(screen.getByRole('button', { name: /^Assess fully: / }));
    expect(assessPreview()).not.toBeNull();
    // The first-pass dialog makes the page inert, so fire the clicks directly (as in AIV-P2-010 above).
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Sara Al Qahtani', hidden: true }));
    fireEvent.click(
      within(barBehindDialog()).getByRole('button', {
        name: 'Choose for interview',
        hidden: true,
      }),
    );
    expect(assessPreview()).toBeNull();
    expect(preview()).toBeTruthy();
  });
});

describe('Scenario: A recorded decision shows as the candidate’s stage (AIV-P1-689)', () => {
  // SAFETY: mutation check: StageLine read the interview whenever there is one -> this test failed
  it('reads "Round 2 shortlist" after Advance, not "Round 1 complete"', () => {
    const [first, ...rest] = nine;
    const held: CandidateRow = {
      ...(first as CandidateRow),
      stage: 'round2_shortlist',
      interview: { id: 'i1', round: 1, roundName: null, status: 'completed', scheduledAt: null, today: false },
    };
    showRanking([held, ...rest]);
    // The stage chart's table has a row for her too: the ranking's own row is the one that names a stage.
    const rows = screen.getAllByRole('row', { name: new RegExp(held.name as string) });
    expect(rows.some((row) => row.textContent.includes('Round 2 shortlist'))).toBe(true);
  });
});

const scoredSkill = (name: string, weightPercent: number, proven: number, claimed: number) => ({
  name,
  weightPercent,
  levelNeeded: 3,
  proven,
  claimed,
  // What the module counts for it; the chip draws this, never its own sum.
  points: Math.round((weightPercent * Math.min(proven, 3)) / 3),
});

// AIV-P1-692: a scored row stays one line; its duplicate and its competencies are behind the arrow.
describe('Feature: Uniform rows with details (AIV-P1-692)', () => {
  const base = scoredRow(1, 'Omar Haddad', 10, 40, []);
  const row: CandidateRow = {
    ...base,
    score: base.score && {
      ...base.score,
      skills: [scoredSkill('Python', 10, 3, 3), scoredSkill('Retrieval', 30, 0, 3)],
    },
    duplicates: { personId: 'p1', mergedCount: 1, undo: { id: 'm1', name: 'Omar H.' }, possible: [] } as never,
  };

  // SAFETY: mutation check: the chip drew `weightPercent` instead of the counted `points` -> this test failed ("30 of 30" on a claim)
  it('shows a chip in the closed row, and tags and Undo merge in the details; a claim is 0 of its weight', async () => {
    showRanking([row]);
    const closed = bodyRows()[0] as HTMLElement;
    expect(within(closed).getByText('1 merged')).toBeTruthy();
    expect(within(closed).queryByRole('button', { name: 'Undo merge' })).toBeNull();
    await showDetails('Omar Haddad');
    const details = closed.nextElementSibling as HTMLElement;
    const tags = within(details).getByRole('list', { name: 'Competencies' });
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Python 10 of 10 backed', 'Retrieval 0 of 30 claimed in CV']);
    expect(within(details).getByRole('button', { name: 'Undo merge' })).toBeTruthy();
  });

  it('a possible duplicate on a scored row is a chip; "Merge?" in the details previews and merges nothing', async () => {
    showRanking([{ ...base, personId: OMAR_2, name: 'Omar Alsuwaidi', duplicates: possibleOmar }]);
    const closed = bodyRows()[0] as HTMLElement;
    expect(within(closed).getByText('Possible duplicate')).toBeTruthy();
    expect(within(closed).queryByRole('button', { name: 'Merge?' })).toBeNull();
    await showDetails('Omar Alsuwaidi');
    await userEvent.click(screen.getByRole('button', { name: 'Merge?' }));
    expect(await screen.findByRole('dialog', { name: /^Preview: / })).toBeTruthy();
    expect(fake.merge).not.toHaveBeenCalled();
  });
});

const heldRow = (n: number, name: string) => ({
  ...unscored(n, { state: 'notAssessed', retry: null, held: true }),
  name,
  held: true as const,
  assess: { candidateId: `p${n}`, jobId: JOB },
  mentions: [
    { name: 'Test automation design', mention: 'mentioned' as const },
    { name: 'API testing', mention: 'cannot_tell' as const },
  ],
});

// AIV-P2-161: everyone not assessed is named, with what their CV mentions, and nobody reads as being assessed.
describe('Scenario: Ranking names everyone who is not assessed', () => {
  it('lists them with their mentions and "Assess fully"; "Assess all 2" previews both', async () => {
    render(
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          jobTitle="Senior AI Engineer"
          awaitingRubric={false}
          rows={[...nine, heldRow(10, 'Fatima Al Hammadi'), heldRow(11, 'Mark Reyes')]}
          bulkActions={['requestEvidence', 'chooseForInterview']}
        />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { name: /not assessed yet$/ })).toBeTruthy();
    expect(
      screen.getAllByText('At least 1 of 2 must-haves mentioned in CV: Test automation design').length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/^Assessing/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Assess fully: Mark Reyes' }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Assess all 2' }));
    expect(screen.getByRole('dialog', { name: /^Assess 2 people fully for this job/ })).toBeTruthy();
  });
});

describe('AIV-P1-776: the list and its counts tell the truth', () => {
  it('counts an unreadable CV with a result citing nothing in neither figure', () => {
    showRanking([
      scoredRow(1, 'Sara Al Qahtani', 68, 84, []),
      { ...unscored(2, { state: 'unreadable', retry: null }), noEvidence: true },
    ]);
    const summary = screen.getByRole('region', { name: /leads on backed evidence/ });
    expect(summary.textContent).toContain('Candidates assessed1 of 2');
    expect(summary.textContent).toContain('1 of 2 read against the 6 competencies · 1 could not be read');
  });

  it('keeps a chosen person with an unreadable CV in the ranked table, outside the assessed count', () => {
    showRanking([
      scoredRow(1, 'Sara Al Qahtani', 68, 84, []),
      {
        ...unscored(2, { state: 'unreadable', retry: null }),
        name: 'Karim Nasser',
        stage: 'interview',
        noEvidence: true,
      },
    ]);
    const ranked = screen.getByRole('table', { name: 'Ranked candidates' });
    expect(within(ranked).getAllByText('Karim Nasser').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: '1 assessed for this job, highest first' })).toBeTruthy();
  });

  it('keeps the unapproved scoring guide note above the not assessed list', () => {
    showRanking([heldRow(1, 'Fatima Al Hammadi')], true);
    const note = screen.getByRole('link', { name: 'Send scoring guide for approval' });
    const list = screen.getByRole('heading', { name: /not assessed yet$/ });
    expect(note.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // SAFETY: mutation check: dropped the unreadable filter from "Assess all" -> this test failed ("Assess all 3")
  it('leaves an unreadable CV out of "Assess all" and keeps its own "Assess fully"', async () => {
    showRanking([
      heldRow(1, 'Fatima Al Hammadi'),
      heldRow(2, 'Mark Reyes'),
      { ...heldRow(3, 'Karim Nasser'), cv: { state: 'unreadable' as const, retry: null, held: true as const } },
    ]);
    expect(screen.getAllByRole('button', { name: 'Assess fully: Karim Nasser' }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Assess all 2' }));
    expect(screen.getByRole('dialog').textContent).not.toContain('Karim Nasser');
  });

  it('puts "Assess all" before the empty table while nobody is assessed', () => {
    showRanking([heldRow(1, 'Fatima Al Hammadi'), heldRow(2, 'Mark Reyes')]);
    const all = screen.getByRole('button', { name: 'Assess all 2' });
    const ranked = screen.getByRole('table', { name: 'Ranked candidates' });
    expect(all.compareDocumentPosition(ranked) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Scenario: "Export CSV" (AIV-P1-209)', () => {
  it.each([
    ['assessed candidates', () => nine],
    ['no candidates', () => []],
    ['applicants and none assessed', () => [unscored(1, { state: 'reading', retry: null })]],
  ])('is one plain link with %s, and absent for a member who may not export', (_, rows) => {
    const page = (canExport?: true) => (
      <IntlProvider {...intl}>
        <Ranking
          canSendEvidence
          followUpPolicy={POLICY}
          jobId={JOB}
          awaitingRubric={false}
          rows={rows()}
          bulkActions={[]}
          {...(canExport && { canExport })}
        />
      </IntlProvider>
    );
    const { rerender } = render(page(true));
    expect(screen.getByRole('link', { name: 'Export CSV' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/ranking/export`,
    );
    rerender(page());
    expect(screen.queryByRole('link', { name: 'Export CSV' })).toBeNull();
  });
});
