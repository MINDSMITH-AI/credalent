import { sortRows } from './listState.ts';
import type { RankingRow } from '@credalent/assessment';
import type { ApplicationListItem, Stage } from '@credalent/intake';
import { describe, expect, it } from 'vitest';
import type { Interview } from '@credalent/interviews';
import {
  bandPositions,
  currentInterviews,
  rankOf,
  tiedRank,
  HIDDEN_BY_DEFAULT,
  HIDEABLE_COLUMNS,
  NO_FILTERS,
  filterRows,
  inProgress,
  labelName,
  listedCount,
  shownStage,
  liveJobCounts,
  liveRows,
  removedRows,
  rowName,
  missingOptions,
  roundLabelKey,
  stageOptions,
  toCandidateRows,
  topRanked,
  type CandidateRow,
  quoteOf,
  QUOTE_MAX,
  stageLineIsStage,
} from './ranking.ts';
import { tellApart } from './tellApart.ts';
import { suggestionCounts } from './simple.ts';

// AIV-P1-034. Synthetic cast only (docs/00-product/personas.md).
const at = new Date('2026-11-14T08:00:00.000Z');
const applicant = (n: number, displayName: string | null, stage: ApplicationListItem['stage'] = 'new') => ({
  applicationId: `a${n}`,
  personId: `p${n}`,
  displayName,
  stage,
  receivedAt: at,
  source: 'email' as const,
  cvReceived: false,
});
const ranked = (n: number, rank: number, backed: number, upTo: number, missing: string[]): RankingRow => ({
  candidateId: `p${n}`,
  rank,
  notYetScored: false,
  backedScore: backed,
  upperBound: upTo,
  verifiedScore: null,
  // One skill bar per missing competency: an id the rubric no longer names ('gone') is left out.
  skills: missing.map((competencyId) => ({
    competencyId,
    weightPercent: 10,
    levelNeeded: 3,
    proven: 1,
    claimed: 2,
    points: 3,
  })),
  meetsNeed: 3,
  competencyCount: 6,
  confidence: 'High',
  missingCritical: missing,
  gaps: missing,
  cited: null,
  band: null,
  assessedAt: at,
});
const names: Record<string, string> = { c4: 'Retrieval and evaluation', c5: 'Product judgement' };

// Intake lists newest first: Huda, Omar (not assessed), Arjun, Sara.
const applicants = [
  applicant(3, 'Huda Al Mansoori', 'in_process'),
  applicant(4, 'Omar Al Suwaidi'),
  applicant(2, 'Arjun Menon'),
  applicant(1, 'Sara Al Qahtani'),
];
const ranking = [
  ranked(1, 1, 68, 84, ['c5']),
  ranked(2, 2, 64, 76, ['c4']),
  ranked(3, 3, 61, 82, ['c4', 'gone']),
  ranked(9, 4, 50, 60, []),
];
const rows = toCandidateRows(applicants, ranking, (id) => names[id]);

describe('toCandidateRows', () => {
  // SAFETY: mutation check: dropped the archived flag in toCandidateRows -> this test failed
  it('keeps an archived person in rank order with their score, marked archived (AIV-P2-140)', () => {
    const archived = toCandidateRows(
      [{ ...applicant(1, 'Maria Santos', 'not_advanced'), archivedAt: at }],
      ranking,
      () => undefined,
    );
    expect(archived[0]).toMatchObject({ name: 'Maria Santos', archived: true, score: { rank: 1, backedScore: 68 } });
    expect(rows.some((r) => 'archived' in r)).toBe(false);
  });

  // SAFETY: mutation check: dropped the `notYetScored` branch in toCandidateRows -> this test failed (Tarek scored, first)
  it('a result citing nothing reads "Not yet scored", after every scored person, still listed (AIV-P1-325)', () => {
    const tarek = { ...ranked(5, 1, 0, 0, []), notYetScored: true };
    const listed = toCandidateRows(
      [applicant(5, 'Tarek Mansour'), applicant(2, 'Arjun Menon')],
      [tarek, { ...ranked(2, 2, 15, 15, []) }],
      () => undefined,
    );
    expect(listed.map((r) => [r.name, r.score?.backedScore ?? null, r.noEvidence ?? false])).toEqual([
      ['Arjun Menon', 15, false],
      ['Tarek Mansour', null, true],
    ]);
  });

  // SAFETY: mutation check: dropped `row.noEvidence ? bucket === 'moreEvidence'` in filterRows -> this test failed
  // (the missing-filter and count branches are asserted here too)
  it('a row with no evidence needs evidence: in that bucket, its count and every missing-evidence filter', () => {
    const listed = toCandidateRows(
      [applicant(5, 'Tarek Mansour'), applicant(2, 'Arjun Menon')],
      [
        { ...ranked(5, 2, 0, 0, []), notYetScored: true },
        { ...ranked(2, 1, 64, 76, []), verifiedScore: 23 },
      ],
      () => undefined,
    );
    const shown = (filters: Partial<typeof NO_FILTERS>) =>
      filterRows(listed, { ...NO_FILTERS, ...filters }).map((r) => r.name);
    expect(shown({ suggestion: 'moreEvidence' })).toEqual(['Tarek Mansour']);
    expect(shown({ suggestion: 'verifyFirst' })).not.toContain('Tarek Mansour');
    expect(shown({ missing: 'Retrieval and evaluation' })).toContain('Tarek Mansour');
    expect(suggestionCounts(listed).moreEvidence).toBe(1);
  });

  it('ranked rows come in rank order, then everyone not yet scored, so nobody drops out of the list', () => {
    expect(rows.map((r) => [r.name, r.score?.rank ?? null])).toEqual([
      ['Sara Al Qahtani', 1],
      ['Arjun Menon', 2],
      ['Huda Al Mansoori', 3],
      ['Omar Al Suwaidi', null],
    ]);
  });

  // The person id reaches the browser since AIV-P1-043: it is the candidate profile's address, an opaque id.
  it('names the missing competencies from the scoring guide and carries the person id for the profile link', () => {
    expect(rows[0]).toEqual({
      id: 'a1',
      personId: 'p1',
      name: 'Sara Al Qahtani',
      stage: 'new',
      score: {
        rank: 1,
        backedScore: 68,
        upperBound: 84,
        verifiedScore: null,
        meetsNeed: 3,
        competencyCount: 6,
        confidence: 'High',
        missing: ['Product judgement'],
        investigate: ['Product judgement'],
        skills: [{ name: 'Product judgement', weightPercent: 10, levelNeeded: 3, proven: 1, claimed: 2, points: 3 }],
        band: null,
        assessedAt: at,
        // AIV-P1-256: the one status line, from the same ranking rows.
        glance: { key: 'meetsSome', meets: 3, count: 6, status: 'informational' },
      },
    });
    // An id the scoring guide does not name is left out, never shown raw.
    expect(rows[2]?.score?.missing).toEqual(['Retrieval and evaluation']);
    expect(rows[2]?.score?.investigate).toEqual(['Retrieval and evaluation']);
  });
});

const band = (from: number) => ({ from, to: from + 9, width: 10, measured: at });

describe('toCandidateRows with claims-only bands (AIV-P1-244)', () => {
  // Intake lists newest first; assessment ranks Huda (backed), then Sara, Arjun in one band, then Omar.
  const banded = toCandidateRows(
    applicants,
    [
      ranked(3, 1, 20, 40, []),
      { ...ranked(1, 2, 0, 47, []), band: band(40) },
      { ...ranked(2, 3, 0, 41, []), band: band(40) },
      { ...ranked(4, 4, 0, 12, []), band: band(10) },
    ],
    () => undefined,
  );

  // AIV-P1-277: a shared band reads "Tied #2–3"; a row alone in its band keeps its single position.
  it("keeps assessment's order and gives every row of a band the band's first and last positions", () => {
    expect(banded.map((r) => [r.name, r.score?.rank, r.score?.tiedTo ?? null, r.score?.band?.from ?? null])).toEqual([
      ['Huda Al Mansoori', 1, null, null],
      ['Sara Al Qahtani', 2, 3, 40],
      ['Arjun Menon', 2, 3, 40],
      ['Omar Al Suwaidi', 4, null, 10],
    ]);
  });

  // AIV-P1-256: Sara and Arjun share the highest claims-only band, so neither is "strongest on paper".
  it("carries each row's status line: a shared top band names no one strongest", () => {
    expect(banded.map((r) => [r.name, r.score?.glance?.key])).toEqual([
      ['Huda Al Mansoori', 'meetsSome'],
      ['Sara Al Qahtani', 'onPaper'],
      ['Arjun Menon', 'onPaper'],
      ['Omar Al Suwaidi', 'onPaper'],
    ]);
  });
});

// AIV-P1-465: a removed application leaves the positions and the bands; the assessment's order is kept.
describe('toCandidateRows with an application removed from the job', () => {
  const withRemoved = toCandidateRows(
    [applicant(3, 'Huda Al Mansoori', 'removed'), applicant(1, 'Sara Al Qahtani'), applicant(2, 'Arjun Menon')],
    [
      ranked(3, 1, 20, 40, []),
      { ...ranked(1, 2, 0, 47, []), band: band(40) },
      { ...ranked(2, 3, 0, 41, []), band: band(40) },
    ],
    () => undefined,
  );

  // SAFETY: mutation check: built `live` from the whole ranking (no removed filter) -> this test failed (Sara read #2–3)
  it('numbers the others again without her: Sara and Arjun read "Tied #1–2", never "#2 of 2"', () => {
    const live = liveRows(withRemoved);
    expect(live.map((r) => [r.name, r.score?.rank, r.score?.tiedTo ?? null])).toEqual([
      ['Sara Al Qahtani', 1, 2],
      ['Arjun Menon', 1, 2],
    ]);
    expect(removedRows(withRemoved).map((r) => r.name)).toEqual(['Huda Al Mansoori']);
  });
});

// AIV-P3-014: Sara withdrew; she leaves the job's ranking and its count, and is not listed with the removed.
describe('toCandidateRows with an application the candidate withdrew', () => {
  const onJob = [applicant(1, 'Sara Al Qahtani', 'withdrawn'), applicant(2, 'Arjun Menon')];
  const withWithdrawn = toCandidateRows(onJob, [ranked(1, 1, 20, 40, []), ranked(2, 2, 10, 30, [])], () => undefined);

  // SAFETY: mutation check: offJob without 'withdrawn' -> this test failed (Sara still ranked #1)
  it('ranks Arjun #1 of 1 without her', () => {
    expect(liveRows(withWithdrawn).map((r) => [r.name, r.score?.rank])).toEqual([['Arjun Menon', 1]]);
    expect(removedRows(withWithdrawn)).toEqual([]);
    expect(listedCount(onJob)).toBe(1);
  });
});

describe('filterRows', () => {
  it('Scenario: Filter by missing evidence: "Retrieval and evaluation" lists Arjun and Huda, not Sara', () => {
    expect(filterRows(rows, { ...NO_FILTERS, missing: 'Retrieval and evaluation' }).map((r) => r.name)).toEqual([
      'Arjun Menon',
      'Huda Al Mansoori',
    ]);
  });

  it('searches names without case, and filters by stage', () => {
    expect(filterRows(rows, { ...NO_FILTERS, query: '  menon ' }).map((r) => r.name)).toEqual(['Arjun Menon']);
    expect(filterRows(rows, { ...NO_FILTERS, stage: 'in_process' }).map((r) => r.name)).toEqual(['Huda Al Mansoori']);
    expect(filterRows(rows, NO_FILTERS)).toHaveLength(4);
  });

  it('offers the stages and missing competencies the rows have, in rank order', () => {
    expect(stageOptions(rows)).toEqual([{ value: 'new' }, { value: 'in_process' }]);
    expect(missingOptions(rows)).toEqual(['Product judgement', 'Retrieval and evaluation']);
  });
});

const held = (over: Partial<Interview>): Interview => ({
  id: 'i1',
  workspaceId: 'w1',
  applicationId: 'a-sara',
  jobId: 'j-ai',
  candidateId: 'p-sara',
  round: 1,
  roundName: null,
  roundFormat: null,
  interviewerUserId: 'u1',
  scheduledAt: new Date('2026-11-14T10:00:00.000Z'),
  status: 'completed',
  rubricVersionId: 'v2',
  competencyIds: [],
  meetingUrl: null,
  timesMoved: 0,
  createdBy: 'u1',
  createdAt: new Date('2026-11-10T08:00:00.000Z'),
  ...over,
});

describe('current interviews and their round line (AIV-P2-007)', () => {
  it('prefers the open round over a held one, the latest held round otherwise, and never a cancelled one', () => {
    const round2 = held({
      id: 'i2',
      round: 2,
      roundName: 'Technical',
      status: 'scheduled',
      scheduledAt: new Date('2026-11-21T07:00:00.000Z'),
      createdAt: new Date('2026-11-15T08:00:00.000Z'),
    });
    const daniel = held({ id: 'i3', applicationId: 'a-daniel', status: 'cancelled' });
    const arjun1 = held({ id: 'i4', applicationId: 'a-arjun' });
    const arjun2 = held({
      id: 'i5',
      applicationId: 'a-arjun',
      round: 2,
      createdAt: new Date('2026-11-16T08:00:00.000Z'),
    });
    const current = currentInterviews([round2, held({}), daniel, arjun2, arjun1], () => false);
    expect(current.get('a-sara')).toEqual({
      id: 'i2',
      round: 2,
      roundName: 'Technical',
      status: 'scheduled',
      scheduledAt: '2026-11-21T07:00:00.000Z',
      today: false,
    });
    expect(current.has('a-daniel')).toBe(false);
    expect(current.get('a-arjun')?.id).toBe('i5');
  });

  // AIV-P1-774: scored before its time (AIV-P1-487) stands as held, so it never hides a round still to be held.
  it('marks an early scorecard, and prefers a panel interview still to be held over it, in either order', () => {
    const early = { ...held({ id: 'early', status: 'scheduled' }), scorecardEarly: true };
    const open = held({ id: 'open', status: 'scheduled', createdAt: new Date('2026-11-09T08:00:00.000Z') });
    expect(currentInterviews([early], () => false).get('a-sara')).toMatchObject({ id: 'early', scored: true });
    for (const order of [
      [early, open],
      [open, early],
    ])
      expect(currentInterviews(order, () => false).get('a-sara')?.id).toBe('open');
  });

  it('reads "today" only for a scheduled round on the viewer\'s day', () => {
    const when = { scheduledAt: '2026-11-20T10:00:00.000Z' };
    expect(roundLabelKey({ ...when, status: 'scheduled', today: true })).toBe('today');
    expect(roundLabelKey({ ...when, status: 'scheduled', today: false })).toBe('scheduled');
    expect(roundLabelKey({ ...when, status: 'completed', today: true })).toBe('completed');
    expect(roundLabelKey({ scheduledAt: null, status: 'to_schedule', today: false })).toBe('to_schedule');
  });
});

// AIV-P1-165 §9: each assessed row's one-line reason, the default columns and "Compare top 3".
const cited = (claim: boolean, competencyId = 'c4') => ({ competencyId, itemId: 'item-1', level: 4, claim });
const reasonOf = (row: RankingRow) => toCandidateRows(applicants, [row], (id) => names[id])[0]?.score?.reason;

describe('the row reason', () => {
  it('names the competency and the cited item the rank rests on', () => {
    expect(reasonOf({ ...ranked(1, 1, 68, 84, []), cited: cited(false) })).toEqual({
      competency: 'Retrieval and evaluation',
      itemId: 'item-1',
      level: 4,
      claim: false,
    });
  });

  // SAFETY: mutation check: `claim: cited.claim` written as `claim: false` in toCandidateRows -> this test failed.
  it('keeps a claim labelled a claim: it counts zero and never reads as backing (AGENTS.md 1.6)', () => {
    expect(reasonOf({ ...ranked(1, 1, 0, 60, []), cited: cited(true) })?.claim).toBe(true);
  });

  it('gives no line when the result cites nothing or the scoring guide does not name the competency: no raw id is shown', () => {
    expect(reasonOf(ranked(1, 1, 68, 84, []))).toBeUndefined();
    expect(reasonOf({ ...ranked(1, 1, 68, 84, []), cited: cited(false, 'gone') })).toBeUndefined();
  });
});

describe('the default columns and "Compare top 3"', () => {
  // Ranking redesign (15 Dec 2026); AIV-P1-685: the stage is a column and the next step is in the row menu.
  it('opens on score, stage, evidence coverage and main gap', () => {
    expect(HIDEABLE_COLUMNS.filter((column) => !HIDDEN_BY_DEFAULT.includes(column))).toEqual([
      'score',
      'stage',
      'meetsNeed',
      'gap',
    ]);
  });

  it('a suggestion filter narrows the list, keeps each rank, and an unscored row never matches it', () => {
    const narrowed = filterRows(rows, { ...NO_FILTERS, suggestion: 'moreEvidence' });
    // Every fixture's verified figure is not yet available, so every scored row needs more evidence.
    expect(narrowed.map((r) => [r.name, r.score?.rank])).toEqual([
      ['Sara Al Qahtani', 1],
      ['Arjun Menon', 2],
      ['Huda Al Mansoori', 3],
    ]);
    expect(filterRows(rows, { ...NO_FILTERS, suggestion: 'interview' })).toEqual([]);
  });

  it('compares the three highest ranked, and is not offered until three are scored', () => {
    expect(topRanked(rows)).toEqual(['p1', 'p2', 'p3']);
    expect(topRanked(rows.filter((row) => row.personId !== 'p2'))).toBeNull();
  });

  // AIV-P1-277: "Compare top 3" is not offered while the order rests on claims.
  it('is not offered while nobody has a backed score; a claims-only third still compares behind a backed lead', () => {
    const zero = rows.map((row) => ({ ...row, score: row.score && { ...row.score, backedScore: 0 } }));
    expect(topRanked(zero)).toBeNull();
    const third = rows.map((row, i) =>
      i === 2 ? { ...row, score: row.score && { ...row.score, backedScore: 0 } } : row,
    );
    expect(topRanked(third)).toEqual(['p1', 'p2', 'p3']);
  });
});

// AIV-P1-172 "An unread CV does not show its file name as the person's name": one rule for every place a row is named.
describe('rowName', () => {
  it.each([
    [{ name: 'Unnamed applicant', fileName: 'sara-cv.docx' }, 'Unnamed applicant'],
    [{ name: 'Sara Al Qahtani' }, 'Sara Al Qahtani'],
    [{ name: null }, 'Unnamed applicant'],
  ])('%j -> %s', (row, shown) => {
    expect(rowName(row, 'Unnamed applicant', 'Unnamed applicant')).toBe(shown);
  });

  it('the search still finds an unread row by its file name', () => {
    const unread = { ...(rows[0] as CandidateRow), name: 'Unnamed applicant', fileName: 'sara-cv.docx' };
    expect(filterRows([unread], { ...NO_FILTERS, query: 'sara-cv' })).toHaveLength(1);
  });
});

const label = (row: { name: string | null; fileName?: string }) =>
  labelName(row, 'Unnamed applicant', `Unnamed applicant, ${row.fileName ?? ''}`);

const cvRow = (state: 'received' | 'noCv') => ({ score: null, cv: { state, retry: null } }) as unknown as CandidateRow;

describe('inProgress (AIV-P1-317)', () => {
  it('counts a row whose CV was received, and not one with no CV', () => {
    expect(inProgress([cvRow('received'), cvRow('received'), cvRow('noCv')])).toBe(2);
  });
});

// Several unread rows: their checkbox and "Try again" labels must differ (WCAG 2.4.6).
describe('labelName', () => {
  it('names an unread row by its file, a read one by its name', () => {
    expect(label({ name: 'Unnamed applicant', fileName: 'sara-cv.docx' })).toBe('Unnamed applicant, sara-cv.docx');
    expect(label({ name: 'Unnamed applicant', fileName: 'rana-cv.pdf' })).toBe('Unnamed applicant, rana-cv.pdf');
    expect(label({ name: 'Sara Al Qahtani' })).toBe('Sara Al Qahtani');
    expect(label({ name: null })).toBe('Unnamed applicant');
  });
});

const rana = (stage: Stage) => ({ personId: 'rana', stage });

describe('AIV-P1-527: liveJobCounts, the one "In N jobs" rule', () => {
  // SAFETY: mutation check: counted every application, removed and withdrawn too -> this test failed
  it('counts a person once per live application, leaving out removed and withdrawn ones', () => {
    const apps = [rana('assessing'), rana('new'), rana('removed'), rana('withdrawn')];
    expect(liveJobCounts([...apps, { personId: 'omar', stage: 'new' }])).toEqual({ rana: 2, omar: 1 });
    expect(liveJobCounts([{ personId: 'omar', stage: 'removed' }])).toEqual({});
  });
});

describe('quoteOf (AIV-P1-518)', () => {
  const reason = { competency: 'LLM systems', itemId: 'i1', level: 4, claim: false };
  const excerpt = { itemId: 'i1', text: 'authored 412 of 460 commits', source: 'llm-eval-harness', checkedAt: null };

  it('quotes the very item a backed reason cites', () => {
    expect(quoteOf(reason, excerpt)).toEqual({ text: excerpt.text, source: excerpt.source, checkedAt: null });
    expect(quoteOf(reason, { ...excerpt, itemId: 'i2' })).toBeUndefined();
    expect(quoteOf(undefined, excerpt)).toBeUndefined();
  });

  // SAFETY: mutation check: removed `reason.claim ||` from quoteOf -> this test failed (the claim was quoted)
  it('never quotes a claim', () => {
    expect(quoteOf({ ...reason, claim: true }, excerpt)).toBeUndefined();
  });

  it('cuts a long excerpt on a whole character', () => {
    const long = quoteOf(reason, { ...excerpt, text: '𝔸'.repeat(QUOTE_MAX + 5) });
    expect(long?.text).toBe(`${'𝔸'.repeat(QUOTE_MAX)}…`);
  });
});

describe('stageLineIsStage (AIV-P1-689)', () => {
  const afterRound1 = {
    id: 'i1',
    round: 1,
    roundName: null,
    status: 'completed',
    scheduledAt: null,
    today: false,
  } as const;
  it.each([
    ['interview', afterRound1, false],
    ['round2_shortlist', afterRound1, true],
    ['round2_shortlist', { ...afterRound1, round: 2 }, false],
    // AIV-P1-774: a Round 1 scorecard in before its time still reads scheduled, and the person has moved on.
    ['round2_shortlist', { ...afterRound1, status: 'scheduled', scored: true }, true],
    ['interview', { ...afterRound1, status: 'scheduled', scored: true }, false],
    ['round2_shortlist', { ...afterRound1, round: 2, status: 'scheduled' }, false],
    ['not_advanced', afterRound1, true],
    ['withdrawn', afterRound1, true],
    ['removed', afterRound1, true],
  ] as const)('%s with %o reads the stage: %s', (stage, interview, expected) => {
    expect(stageLineIsStage({ stage, interview })).toBe(expected);
  });
});

const roundOf = (status: 'scorecard_due' | 'scheduled', round = 1) =>
  ({ id: 'i', round, roundName: null, status, scheduledAt: null, today: false }) as const;
const staged = (id: string, stage: CandidateRow['stage'], i?: CandidateRow['interview']) =>
  ({ id, personId: id, name: id, stage, score: null, ...(i && { interview: i }) }) as CandidateRow;

describe('AIV-P1-E23: the Stage filter and sort follow what the rows read', () => {
  const lines = [
    staged('due', 'interview', roundOf('scorecard_due')),
    staged('out', 'not_advanced'),
    staged('new', 'new'),
    staged('short', 'round2_shortlist'),
  ];

  it('offers the round a row reads, in pipeline order', () => {
    expect(stageOptions(lines).map((o) => o.value)).toEqual([
      'new',
      'interview',
      'round:1:scorecard_due',
      'round2_shortlist',
      'not_advanced',
    ]);
    const only = (stage: 'interview' | 'round:1:scorecard_due') =>
      filterRows(lines, { ...NO_FILTERS, stage }).map((r) => r.id);
    expect([only('round:1:scorecard_due'), only('interview')]).toEqual([['due'], ['due']]);
  });

  it('sorts by Stage in pipeline order, not by the stage key', () => {
    expect(sortRows(lines, { column: 'stage', direction: 'ascending' }).map((r) => r.id)).toEqual([
      'new',
      'due',
      'short',
      'out',
    ]);
  });
});

// AIV-P2-164 (B6): one position, worded one way, on every profile place.
const sayRank = (key: 'rankOf' | 'rankOfTied' | 'claimsOnly', v: { rank: number; tiedTo: number; total: number }) =>
  key === 'claimsOnly'
    ? 'Claims only'
    : key === 'rankOf'
      ? `#${v.rank} of ${v.total}`
      : `Tied #${v.rank}–${v.tiedTo} of ${v.total}`;

describe('rankOf', () => {
  const shared = { from: 30, to: 39, width: 10, measured: new Date('2026-12-04T12:00:00.000Z') };
  // Positions 7 to 19 share the claims-only band 30–39; position 20 is alone in the band below.
  const positions = [
    ...Array.from({ length: 6 }, (_, i) => ({ rank: i + 1, band: null })),
    ...Array.from({ length: 13 }, (_, i) => ({ rank: i + 7, band: shared })),
    { rank: 20, band: { ...shared, from: 20, to: 29 } },
  ];
  const bands = bandPositions(positions);
  const placeOf = (i: number) => tiedRank(positions[i] as (typeof positions)[number], bands);

  // mutation check: passed `row` instead of `tiedRank(row, bands)` -> this test failed ("#14 of 22")
  it('states a shared band as its positions, never a place inside it', () => {
    expect(rankOf(sayRank, placeOf(13), 22)).toBe('Tied #7–19 of 22');
  });

  it('states a position nobody shares as itself', () => {
    expect(rankOf(sayRank, placeOf(0), 22)).toBe('#1 of 22');
    expect(rankOf(sayRank, placeOf(19), 22)).toBe('#20 of 22');
  });

  // mutation check: dropped the claimsOnly branch -> this test failed ("#20 of 22")
  it('states a claims-only row alone in its band as claims only, never a rank (AGENTS.md 1.6)', () => {
    expect(rankOf(sayRank, { ...placeOf(19), claimsOnly: true }, 22)).toBe('Claims only');
    expect(rankOf(sayRank, { ...placeOf(13), claimsOnly: true }, 22)).toBe('Tied #7–19 of 22');
  });
});

describe('AIV-P1-782: two people of one name', () => {
  const added = new Date('2026-12-03T08:00:00.000Z');
  const person = (personId: string, name: string | null, email?: string) => ({ personId, name, email, addedAt: added });

  it('are told apart by address, else by when they were added; everyone else needs nothing', () => {
    const people = [
      person('p1', 'Omar Haddad', 'omar.haddad@example.com'),
      person('p2', 'omar  haddad', 'o.haddad@example.com'),
      person('p3', 'Omar Haddad'),
      person('p4', 'Sara Al Qahtani', 'sara@example.com'),
      // One person on two jobs is no namesake; people not named yet have no name to share.
      person('p4', 'Sara Al Qahtani', 'sara@example.com'),
      person('p5', null),
      person('p6', 'Unnamed applicant'),
      person('p7', 'Unnamed applicant'),
    ];
    expect(Object.fromEntries(tellApart(people))).toEqual({
      p1: { email: 'omar.haddad@example.com' },
      p2: { email: 'o.haddad@example.com' },
      p3: { addedAt: added },
    });
  });

  it('an address both have tells nothing: when they were added does', () => {
    const shared = 'jobs@agency.example.com';
    expect([...tellApart([person('p1', 'Omar Haddad', shared), person('p2', 'Omar Haddad', shared)]).values()]).toEqual(
      [{ addedAt: added }, { addedAt: added }],
    );
  });
});

it('AIV-P1-782: someone with a result reads "Assessed", not "Assessing", and any other stage stands', () => {
  expect(shownStage({ stage: 'assessing', score: null })).toBe('assessing');
  expect(shownStage({ stage: 'assessing', score: {} })).toBe('assessed');
  expect(shownStage({ stage: 'assessing', score: null, noEvidence: true })).toBe('assessed');
  expect(shownStage({ stage: 'interview', score: {} })).toBe('interview');
});
