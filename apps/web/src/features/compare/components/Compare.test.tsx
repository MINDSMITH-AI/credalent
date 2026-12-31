// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PackView } from '@/features/ranking/domain/pack.ts';
import type { CandidateRow, Skill } from '@/features/ranking/domain/ranking.ts';
import type { CompareColumn, CompareData, TradeoffsView } from '../domain/compare.ts';
import { Compare, type CompareView } from './Compare.tsx';
import { Tradeoffs } from './Tradeoffs.tsx';

// AIV-P1-047, AIV-P1-265: the comparison’s states in Simple mode, most of which the e2e spec does not reach. The rules
// behind the ★ and the lines are unit-tested in compare.test.ts. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const JOB = '0190d4a2-0000-7000-9000-000000001031';
const base = {
  jobId: JOB,
  jobTitle: 'QA Automation Engineer',
  selectionHref: `/app/jobs/${JOB}/candidates?selected=a1`,
};
// Board S.5's first rows: [name, weight, need], then Priya’s, Daniel’s and Hessa’s proven levels.
const SKILLS: [string, number, number, number, number, number][] = [
  ['Automated test suites', 14, 4, 4, 4, 4],
  ['CI test runs', 12, 4, 4, 4, 5],
  ['Test frameworks', 12, 4, 5, 3, 4],
  ['Risk-based testing', 9, 3, 2, 4, 2],
];
const ROWS = SKILLS.map(([name, weightPercent, needed]) => ({ competencyId: name, name, weightPercent, needed }));
const skills = (at: 3 | 4 | 5): Skill[] =>
  SKILLS.map((s) => ({ name: s[0], weightPercent: s[1], levelNeeded: s[2], proven: s[at], claimed: s[at], points: 0 }));
const candidate = (
  personId: string,
  name: string,
  rank: number,
  backedScore: number,
  verifiedScore: number,
  of: Skill[],
): CandidateRow => ({
  id: `a-${personId}`,
  personId,
  name,
  stage: 'new',
  score: {
    rank,
    backedScore,
    upperBound: backedScore + 10,
    verifiedScore,
    meetsNeed: 2,
    competencyCount: SKILLS.length,
    confidence: 'Medium',
    missing: [],
    investigate: [],
    skills: of,
    band: null,
    assessedAt: new Date('2026-12-05T08:00:00.000Z'),
  },
});
// 82% match with 72% of it verified; 75% and 56%; 75% and 52%: all three suggested Interview.
const priya = candidate('p1', 'Priya Nair', 1, 82, 59, skills(3));
const daniel = candidate('p2', 'Daniel Novak', 2, 75, 42, skills(4));
const hessa = candidate('p3', 'Hessa Al Mazrouei', 3, 75, 39, skills(5));
const ready = (
  candidates: CandidateRow[],
  more: Partial<Pick<Extract<CompareData, { status: 'ready' }>, 'client' | 'packs'>> = {},
): CompareData => ({
  ...base,
  status: 'ready',
  preparedAt: new Date('2026-11-27T21:30:00Z'),
  rows: ROWS,
  skills: [],
  candidates,
  client: null,
  packs: null,
  ...more,
});
// AIV-P1-564: the skill rows sit beside the competencies, with no figure of their own.
it('Scenario: Compare by skill: each state in words with a way to its evidence, and no combined number', () => {
  show({
    ...ready([priya, daniel]),
    status: 'ready',
    skills: [
      {
        id: 'platform:python',
        name: 'Python',
        required: 4,
        cells: { [priya.personId]: { state: 'claimed', level: null } },
      },
    ],
  } as CompareData);
  const table = within(screen.getByRole('table', { name: 'Skills' }));
  table.getByText('Claimed only, nothing to inspect');
  table.getByText('Skill assessment not yet available');
  expect(table.getByRole('link', { name: /See the evidence.*Python/ }).getAttribute('href')).toContain(
    '#skill-platform-python',
  );
});

// AIV-P1-564 "Compare by skill": two scores, each named and with its basis, and no third figure made of them.
it('Scenario: Compare by skill: the competency score and the skill score side by side, each with its basis', () => {
  const skillFit = { backed: 40, upTo: 90, covered: 1, total: 2 };
  show({
    ...ready([{ ...priya, score: priya.score && { ...priya.score, skillFit } }, daniel]),
    status: 'ready',
    skills: [{ id: 'platform:python', name: 'Python', required: 4, cells: {} }],
  } as CompareData);
  const scores = within(screen.getByRole('table', { name: 'Candidates compared competency by competency' }));
  const head = within(scores.getByRole('columnheader', { name: /Priya Nair/ }));
  head.getByText('Competency score');
  head.getByText(/Skill score/);
  head.getByRole('img', { name: /^82 of 100/ });
  head.getByRole('img', { name: /40 of 100/ });
  expect(head.getAllByText('Observed')).toHaveLength(2);
  expect(head.queryByRole('img', { name: /^(61|122) of 100/ })).toBeNull();
  // No skill score yet: said, never a number.
  within(scores.getByRole('columnheader', { name: /Daniel Novak/ })).getByText('Skill assessment not yet available');
});

const show = (view: CompareView, pack?: PackView) =>
  render(
    <IntlProvider {...intl}>
      <Compare view={view} pack={pack} />
    </IntlProvider>,
  );
/** The pack preview-confirm as the controller hands it over, closed. */
const packView = (onPreview = vi.fn()): PackView => ({
  packs: [],
  preview: null,
  opened: 0,
  onPreview,
  target: 'new',
  onTargetChange: vi.fn(),
  name: '',
  onNameChange: vi.fn(),
  reason: 'Shortlist for the hiring decision',
  onReasonChange: vi.fn(),
  reasonValid: true,
  canConfirm: false,
  error: null,
  done: null,
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
});
const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });
const cells = (name: string) => within(row(name)).getAllByRole('cell');
const TRIO = [priya, daniel, hessa];

describe('Scenario: The top 3 compared, with computed stars and recommendation lines', () => {
  it('shows one row per skill with its weight and need', () => {
    show(ready(TRIO));
    expect(screen.getByRole('heading', { level: 2, name: 'Compare candidates' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(within(row('Risk-based testing')).getByRole('rowheader').textContent).toBe(
      'Risk-based testingweight 9% · needs Proficient (3 of 5)',
    );
  });

  it('marks the one strictly strongest with a focusable ★ named "Strongest", and nobody on a tie', () => {
    show(ready(TRIO));
    const star = within(cells('Risk-based testing')[1] as HTMLElement).getByRole('img', { name: 'Strongest' });
    expect(star.getAttribute('tabindex')).toBe('0');
    expect(star.className).toContain('bg-hl');
    expect(within(cells('Risk-based testing')[0] as HTMLElement).queryByRole('img', { name: 'Strongest' })).toBeNull();
    expect(within(row('Automated test suites')).queryByRole('img', { name: 'Strongest' })).toBeNull();
    // Each level is named in words: proven against the need.
    expect(
      within(cells('Risk-based testing')[1] as HTMLElement).getByRole('img', {
        name: 'Risk-based testing: 4 backed, need Proficient (3 of 5)',
      }),
    ).toBeTruthy();
  });

  // SAFETY: mutation check: dropped the `belowNeed` branch of the level’s name -> this test failed (it read "2 backed, need Proficient (3 of 5)").
  it('names a level below the need in words and gives it no ★', () => {
    show(ready(TRIO));
    const priyaCell = within(cells('Risk-based testing')[0] as HTMLElement);
    expect(
      priyaCell.getByRole('img', {
        name: 'Risk-based testing: Developing (2 of 5), below the need of Proficient (3 of 5)',
      }),
    ).toBeTruthy();
    expect(priyaCell.queryByRole('img', { name: 'Strongest' })).toBeNull();
  });

  it('says who is the safest pick and who to pick if a skill matters most, from the figures', () => {
    show(ready(TRIO));
    const lines = screen.getByRole('region', { name: 'What the figures say' });
    expect(lines.textContent).toContain('Priya Nair is the safest pick');
    expect(lines.textContent).toContain(
      '7 points ahead on score, and 72% of it is confirmed by a second source. Strongest on 1 of 4 competencies.',
    );
    expect(lines.textContent).toContain('Pick Daniel Novak if Risk-based testing matters most');
    expect(lines.textContent).toContain('Stronger than Priya Nair there. Same suggestion: interview.');
    expect(lines.textContent).toContain('Pick Hessa Al Mazrouei if CI test runs matters most');
  });

  it('gives each candidate a card: one strength and one gap in words, skills won and the verified share', () => {
    show(ready(TRIO));
    const cards = within(screen.getByRole('region', { name: 'What the figures say' })).getAllByRole('article');
    expect(cards.map((c) => within(c).getByRole('heading', { level: 3 }).textContent)).toEqual([
      'Priya Nair',
      'Daniel Novak',
      'Hessa Al Mazrouei',
    ]);
    expect(cards[1]?.textContent).toContain('Strongest on Risk-based testing');
    expect(
      cards.map((c) => c.textContent?.match(/Strongest on \d competency\d+% confirmed by a second source/)?.[0]),
    ).toEqual([
      'Strongest on 1 competency72% confirmed by a second source',
      'Strongest on 1 competency56% confirmed by a second source',
      'Strongest on 1 competency52% confirmed by a second source',
    ]);
    expect(screen.getAllByText(/: needs evidence$/).length).toBeGreaterThan(0);
  });

  it('marks the safest pick "Top pick" with a ★ and its word; the others read "Meets N of M"', () => {
    show(ready(TRIO));
    const headers = screen.getAllByRole('columnheader');
    expect(headers[1]?.textContent).toContain('★Top pick');
    expect(headers[2]?.textContent).toMatch(/Meets \d+ of \d+/);
    // The Ring is the backed score, named with both numbers (AGENTS.md 1.6).
    expect(within(headers[1] as HTMLElement).getByRole('img', { name: /^82 of 100 backed by evidence/ })).toBeTruthy();
  });

  it('gives the table row and column headers, the name linking to the profile', () => {
    show(ready(TRIO));
    const headers = screen.getAllByRole('columnheader');
    expect(headers).toHaveLength(4);
    expect(headers[0]?.textContent).toBe('CompetencyBacked by evidenceRests on a claimUnknown');
    expect(
      within(headers[1] as HTMLElement)
        .getByRole('link', { name: 'Priya Nair' })
        .getAttribute('href'),
    ).toBe(`/app/candidates/p1?job=${JOB}`);
    expect(headers[1]?.textContent).toContain('Interview');
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent?.split('weight')[0])).toEqual(
      SKILLS.map((s) => s[0]),
    );
  });
});

describe('Scenario: No safest pick when the top match is tied or not an Interview suggestion', () => {
  it('names nobody safest on a tie, and each "pick if" line names a skill they alone lead', () => {
    show(ready([daniel, hessa]));
    expect(screen.queryByText(/safest pick/)).toBeNull();
    // SAFETY: mutation check: Head's `topPick` passed as true for every column -> this test failed
    expect(screen.getAllByRole('columnheader').filter((h) => h.textContent?.includes('Top pick'))).toHaveLength(0);
    const lines = screen.getByRole('region', { name: 'What the figures say' });
    expect(lines.textContent).toContain('Pick Daniel Novak if Risk-based testing matters most');
    expect(lines.textContent).toContain('Pick Hessa Al Mazrouei if CI test runs matters most');
    expect(lines.textContent).toContain('The strongest of those compared there. Suggestion: interview.');
  });

  it('gives no "pick" or "safest" line and no "Top pick" when nobody leads anything and nobody is safest', () => {
    show(ready([daniel, { ...daniel, id: 'a-p4', personId: 'p4', name: 'Omar Al Suwaidi' }]));
    expect(screen.queryByText('Top pick')).toBeNull();
    const lines = screen.getByRole('region', { name: 'What the figures say' });
    expect(lines.textContent).not.toMatch(/safest pick|^Pick /);
    expect(lines.textContent).not.toContain('matters most');
  });
});

describe('Scenario: Two to ten candidates', () => {
  it('keeps a candidate who is not scored yet in view, saying so, with no level and no ★', () => {
    show(ready([priya, { id: 'a9', personId: 'p9', name: null, stage: 'new', score: null }]));
    expect(screen.getAllByRole('columnheader')[2]?.textContent).toBe(
      // AIV-P1-787, F106: the name comes first.
      'Unnamed applicantNot yet scoredNot yet available',
    );
    expect(cells('Risk-based testing')[1]?.textContent).toBe('Not yet available');
    const card = within(screen.getByRole('region', { name: 'What the figures say' })).getAllByRole('article')[1];
    expect(card?.textContent).toBe('Unnamed applicantStrongest on 0 competenciesSecond-source share not yet available');
  });

  it('scrolls the candidate columns while the skill column stays in view', () => {
    const { container } = show(ready(TRIO));
    expect(container.querySelector('.overflow-x-auto')).toBeTruthy();
    expect(within(row('Risk-based testing')).getByRole('rowheader').className).toContain('sticky');
  });
});

const secondary = () => screen.getByRole('link', { name: 'Change candidates' }).className;

describe('Scenario: Sending opens the shortlist flow and sends nothing', () => {
  it('offers "Send shortlist to Falcon Pay" as the one primary action, opening the preview for the three', async () => {
    const onPreview = vi.fn();
    show(ready(TRIO, { client: 'Falcon Pay', packs: [] }), packView(onPreview));
    const send = screen.getByRole('button', { name: 'Send shortlist to Falcon Pay' });
    expect(send.className).not.toBe(secondary());
    await userEvent.click(send);
    expect(onPreview).toHaveBeenCalledWith(['a-p1', 'a-p2', 'a-p3']);
  });

  it('reads "Add these to a shortlist" when the job has no client', () => {
    show(ready(TRIO, { packs: [] }), packView());
    expect(screen.getByRole('button', { name: 'Add these to a shortlist' })).toBeTruthy();
  });

  it('offers nothing to send to a member the server gave no pack action', () => {
    show(ready(TRIO, { client: 'Falcon Pay' }));
    expect(screen.queryByRole('button', { name: /^Send shortlist|^Add these/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Change candidates' }).getAttribute('href')).toBe(base.selectionHref);
  });
});

describe('Meets N of M (AIV-P1-513)', () => {
  // SAFETY: mutation check: the chip counted `s.claimed >= s.levelNeeded` from the skills -> this test failed (Meets 4 of 4)
  it('shows the assessment’s count, which a claim above the need never raises', () => {
    const claims = skills(3).map((s) => ({ ...s, claimed: 5 }));
    const ahead = candidate('p5', 'Omar Al Suwaidi', 4, 60, 30, claims);
    show(ready([priya, ahead]));
    expect(screen.getAllByRole('columnheader')[2]?.textContent).toContain('Meets 2 of 4');
  });
});

describe('The assistant strip (AIV-P1-513)', () => {
  it('asks the page’s own question, names nobody, and is not shown without a way to ask', async () => {
    const onAsk = vi.fn();
    render(
      <IntlProvider {...intl}>
        <Compare view={ready(TRIO)} onAsk={onAsk} />
      </IntlProvider>,
    );
    expect(screen.getByText('Show a job’s ranking')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'What separates the first and second candidates?' }));
    expect(onAsk).toHaveBeenCalledWith('What separates the first and second candidates?');
    cleanup();
    show(ready(TRIO));
    expect(screen.queryByText('Show a job’s ranking')).toBeNull();
  });
});

describe('Scenario: The print view is a clean, safe hand-off', () => {
  it('prints the date prepared in the workspace time zone and "Confidential", and no action', () => {
    const { container } = show(ready(TRIO));
    // 21:30 UTC on 27 Nov is 28 Nov in Dubai.
    const prepared = screen.getByText('Prepared 28 November 2026 · Confidential');
    expect(prepared.className).toMatch(/\bhidden\b.*\bprint:block\b/);
    expect(screen.getByRole('link', { name: 'Change candidates' }).parentElement?.className).toContain('print:hidden');
    expect(container.querySelector('.overflow-x-auto')?.className).toContain('print:overflow-visible');
  });
});

const sara: CompareColumn = { candidateId: 'p1', name: 'Sara Al Qahtani', score: { backed: 68, upTo: 84 } };
const huda: CompareColumn = { candidateId: 'p3', name: 'Huda Al Mansoori', score: { backed: 61, upTo: 82 } };

describe('Scenario: One candidate', () => {
  it('asks for 2 to 10 candidates and offers "Change candidates", with no comparison', () => {
    show({ ...base, status: 'tooFew' });
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
    expect(screen.getByText('Choose 2 to 10 candidates to compare')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change candidates' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the page when it fails', () => {
  it('offers a retry on an error without showing the error', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    // AIV-P1-495: the job header above holds the page's one h1 and its breadcrumb.
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const PROFILE = `/app/candidates/p3?job=${JOB}`;
const ONLY = 'is the only one compared with verified work on Arabic and bilingual NLP.';
const EXCERPT = 'Arabic OCR pipeline, public and documented.';
const fact = { text: ONLY, ofSnapshot: true, citations: [] };
const work = {
  text: EXCERPT,
  ofSnapshot: false,
  citations: [{ key: 'i4:0', quote: EXCERPT, label: 'arabic-ocr', href: `${PROFILE}#evidence-i4` }],
};
const writtenWith = (statements: (typeof fact | typeof work)[]): TradeoffsView => ({
  status: 'written',
  candidates: [{ candidateId: 'p3', name: 'Huda Al Mansoori', profileHref: PROFILE, statements }],
});
const tradeoffs = (view: TradeoffsView | null, columns = [sara, huda], pending = false) => {
  const onWrite = vi.fn();
  render(
    <IntlProvider {...intl}>
      <Tradeoffs view={view} pending={pending} onWrite={onWrite} columns={columns} />
    </IntlProvider>,
  );
  return onWrite;
};

describe('Scenario: Trade-offs cite evidence', () => {
  it('is shown only when a person asks', async () => {
    const onWrite = tradeoffs(null);
    expect(screen.getByText(/^Picked by AI from each candidate’s assessment and cited work/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show how they differ' }));
    expect(onWrite).toHaveBeenCalledOnce();
  });

  it('says a fact of the candidate by name, links each statement to the evidence it rests on, and ends on the gap', () => {
    tradeoffs(writtenWith([fact, work]));
    const items = within(screen.getByRole('list', { name: 'Huda Al Mansoori' })).getAllByRole('listitem');
    expect(items[0]?.textContent).toBe(`Huda Al Mansoori ${ONLY} Source: Huda Al Mansoori’s assessment`);
    expect(
      within(items[0] as HTMLElement)
        .getByRole('link', { name: 'Huda Al Mansoori' })
        .getAttribute('href'),
    ).toBe(PROFILE);
    const link = within(items[1] as HTMLElement).getByRole('link');
    expect(link.getAttribute('href')).toBe(`${PROFILE}#evidence-i4`);
    expect(link.querySelector('mark')?.textContent).toContain(EXCERPT);
    expect(items[1]?.textContent).toContain('Source: arabic-ocr');
    expect(
      screen.getByText(/7 points separate the 2 candidates\. If the open claims hold, they can change this order\./),
    ).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  // SAFETY: mutation check: removed the "Source" link from a statement of the snapshot's facts in Tradeoffs -> this test failed
  it('links a fact of the snapshot to the profile that shows its evidence, so no sentence cites nothing (AIV-P1-495)', () => {
    tradeoffs(writtenWith([fact]));
    const [item] = within(screen.getByRole('list', { name: 'Huda Al Mansoori' })).getAllByRole('listitem');
    expect(
      within(item as HTMLElement)
        .getByRole('link', { name: 'Source: Huda Al Mansoori’s assessment' })
        .getAttribute('href'),
    ).toBe(PROFILE);
  });

  // SAFETY: mutation check: removed the "Cited evidence for <name>" label from Tradeoffs -> this test failed (no name on the item)
  it('names the candidate on a statement about their work too, even when it is their only one', () => {
    tradeoffs(writtenWith([work]));
    const [item] = within(screen.getByRole('list', { name: 'Huda Al Mansoori' })).getAllByRole('listitem');
    expect(item?.textContent).toMatch(/^Cited evidence for Huda Al Mansoori:/);
  });

  it('calls no gap small: the order line shows only when claims could change the order', () => {
    tradeoffs(writtenWith([fact]), [
      { ...sara, score: { backed: 80, upTo: 90 } },
      { ...sara, score: { backed: 40, upTo: 60 } },
    ]);
    expect(screen.getByText(/40 points separate the 2 candidates\.$/)).toBeTruthy();
    expect(screen.queryByText(/change this order/)).toBeNull();
  });
});

describe('Scenario: Trade-offs unavailable', () => {
  it('says the summary is unavailable and the grid complete, and lets the person try again', () => {
    tradeoffs({ status: 'unavailable' });
    expect(screen.getByText('How they differ is not available right now. The grid above is complete.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('is not offered with fewer than 2 scored candidates', () => {
    tradeoffs(null, [sara, { candidateId: 'p9', name: null, score: null }]);
    expect(screen.getByText('This compares scored candidates. Fewer than 2 here are scored.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Scenario: Trade-offs for whoever is scored', () => {
  const notYet: CompareColumn = { candidateId: 'p7', name: 'Priya Nair', score: null };

  it('is offered for the 2 scored of 3, and names the one who is not scored yet', async () => {
    const onWrite = tradeoffs(null, [sara, huda, notYet]);
    expect(screen.getByText('Priya Nair is not scored yet.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show how they differ' }));
    expect(onWrite).toHaveBeenCalledOnce();
  });

  it('writes the statements for the scored, each citing its evidence, and counts only them', () => {
    tradeoffs(writtenWith([fact, work]), [sara, huda, notYet]);
    const items = within(screen.getByRole('list', { name: 'Huda Al Mansoori' })).getAllByRole('listitem');
    expect(
      within(items[1] as HTMLElement)
        .getByRole('link')
        .getAttribute('href'),
    ).toBe(`${PROFILE}#evidence-i4`);
    expect(screen.queryByRole('list', { name: 'Priya Nair' })).toBeNull();
    expect(screen.getByText('Priya Nair is not scored yet.')).toBeTruthy();
    expect(screen.getByText(/7 points separate the 2 scored candidates\./)).toBeTruthy();
  });
});
