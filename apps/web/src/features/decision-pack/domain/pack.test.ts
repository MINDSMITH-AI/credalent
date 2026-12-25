import type { HistoryStep } from '@credalent/assessment';
import { describe, expect, it } from 'vitest';
import {
  linkAccess,
  byBackedScore,
  nextRound,
  scoreNow,
  byNeed,
  copyToEmptyReasons,
  NOTE_MAX,
  isAssessment,
  numberedSources,
  packQuestions,
  recordDecisionsSchema,
  standing,
  unreasoned,
} from './pack.ts';

// AIV-P1-116: "Backed by evidence" and "Still to test in the interview" in the hiring owner's preview.
const row = (competencyId: string, proven: number, needed: number) => ({
  competencyId,
  name: competencyId,
  proven,
  claimed: proven,
  needed,
});

describe('byNeed', () => {
  it('a competency backed at the level the job needs is a strength; one level below is still to test', () => {
    const [meets, above, short] = [row('meets', 3, 3), row('above', 4, 3), row('short', 2, 3)];
    expect(byNeed([meets, above, short])).toEqual({ strengths: [meets, above], risks: [short] });
  });
});

// AIV-P1-165 section 13: the pack reads in order of evidence score, and one line separates each member from the one above.
describe('byBackedScore and standing', () => {
  const [maria, priya, daniel] = [
    { name: 'Maria Santos', backedScore: 31, upperBound: 69 },
    { name: 'Priya Nair', backedScore: 49, upperBound: 77 },
    { name: 'Daniel Novak', backedScore: 55, upperBound: 78 },
  ];

  it('orders by evidence score, highest first, without changing the pack it was given', () => {
    const joined = [maria, priya, daniel];
    expect(byBackedScore(joined).map((m) => m.name)).toEqual(['Daniel Novak', 'Priya Nair', 'Maria Santos']);
    expect(joined[0]).toBe(maria);
  });

  // SAFETY: mutation check: sorted by upperBound instead of backedScore -> this test failed (a claim range moved a member up)
  it('never lets a claim range reorder members: a tie keeps the order they joined in', () => {
    const [first, second] = [
      { name: 'Priya Nair', backedScore: 49, upperBound: 60 },
      { name: 'Maria Santos', backedScore: 49, upperBound: 90 },
    ];
    expect(byBackedScore([first, second])).toEqual([first, second]);
    expect(byBackedScore([{ name: 'Daniel Novak', backedScore: 40, upperBound: 99 }, first])[0]).toBe(first);
  });

  it('says what separates a member from the one above', () => {
    const ordered = byBackedScore([maria, priya, daniel]);
    expect(standing(ordered, 0, '')).toEqual({ key: 'first' });
    expect(standing(ordered, 1, 'Daniel Novak')).toEqual({ key: 'below', name: 'Daniel Novak', points: 6 });
    expect(standing([priya, { ...maria, backedScore: 49 }], 1, 'Priya Nair')).toEqual({
      key: 'level',
      name: 'Priya Nair',
    });
  });
});

const cite = (itemId: string | null, quote: string) => ({
  itemId,
  label: itemId ?? 'Assessment',
  quote,
  claim: false,
});

describe('numberedSources', () => {
  it('numbers each source once, in the order first cited, the facts included', () => {
    const [repo, facts, again] = [cite('repo', 'a'), cite(null, 'b'), cite('repo', 'c')];
    expect(numberedSources([repo, facts, again, cite(null, 'd')])).toEqual([repo, facts]);
  });

  // AIV-P1-499. SAFETY: mutation check: keyed numberedSources by itemId alone -> this test failed (one source, "Assessment")
  it("keeps an interviewer's recommendation (no item) apart from the assessment's facts", () => {
    const facts = cite(null, 'a');
    const recommendation = { ...cite(null, 'Round 2 shortlist'), label: 'Round 1 interviewer recommendation' };
    expect(numberedSources([recommendation, facts, recommendation])).toEqual([recommendation, facts]);
    expect(isAssessment(facts)).toBe(true);
    expect(isAssessment(recommendation)).toBe(false);
  });
});

// AIV-P1-176: "Questions worth asking" on the hiring owner's cards.
const q = (text: string, label: string | null) => ({
  text,
  strongAnswer: '',
  weakAnswer: '',
  citations: [{ key: text, quote: '', label, highlighted: false }],
});
describe('packQuestions', () => {
  it('maps each stored state, keeps at most 3 questions, and names each source once', () => {
    expect(packQuestions(null)).toEqual({ status: 'not_suggested' });
    expect(packQuestions({ status: 'not_suggested' })).toEqual({ status: 'not_suggested' });
    expect(packQuestions({ status: 'no_gaps' })).toEqual({ status: 'no_gaps' });
    expect(packQuestions({ status: 'suggested', resultId: 'r1', stale: true, gaps: [] })).toEqual({ status: 'stale' });
    expect(packQuestions({ status: 'suggested', resultId: 'r1', stale: false, gaps: [] })).toEqual({
      status: 'not_suggested',
    });
    const twice = { ...q('A?', 'CV'), citations: [...q('A?', 'CV').citations, ...q('A?', 'CV').citations] };
    expect(
      packQuestions({
        status: 'suggested',
        resultId: 'r1',
        stale: false,
        gaps: [
          {
            competencyId: 'c1',
            name: 'Retrieval',
            questions: [twice, { ...q('X?', 'CV'), citations: [] }, q('B?', null)],
          },
          { competencyId: 'c2', name: 'Evaluation', questions: [q('C?', 'CV'), q('D?', 'CV')] },
        ],
      }),
    ).toEqual({
      status: 'suggested',
      questions: [
        { text: 'A?', sources: ['CV'] },
        { text: 'B?', sources: [null] },
        { text: 'C?', sources: ['CV'] },
      ],
    });
  });
});

// AIV-P1-191: a question about the candidate's own code names its file and lines on the card, never the code or a link.
describe('packQuestions: code citations', () => {
  it('keeps a question that cites only code', () => {
    const code = [{ key: 'code:0', file: 'checkout.spec.ts', startLine: 41, endLine: 44, href: 'https://x' }];
    const questions = [{ ...q('Why?', 'CV'), citations: [], code }];
    expect(
      packQuestions({
        status: 'suggested',
        resultId: 'r1',
        stale: false,
        gaps: [{ competencyId: 'c1', name: 'Design', questions }],
      }),
    ).toEqual({
      status: 'suggested',
      questions: [{ text: 'Why?', sources: [], code: [{ file: 'checkout.spec.ts', startLine: 41, endLine: 44 }] }],
    });
  });
});

// AIV-P1-272: each candidate's decision carries its own reason.
describe('Give each candidate their own reason', () => {
  const [PACK, SARA, HUDA] = [
    '0190d4a2-0000-7000-8000-000000000002',
    '0190d4a2-0000-7000-8000-000000000021',
    '0190d4a2-0000-7000-8000-000000000022',
  ];
  const input = (reason: unknown) => ({
    packId: PACK,
    decisions: [
      { candidateId: SARA, decision: 'advance', reason: 'Round 1 scorecard and evidence reviewed' },
      { candidateId: HUDA, decision: 'hold', reason },
    ],
  });

  it('the strict schema takes a trimmed reason per decision and refuses an empty, blank or over-long one', () => {
    const parsed = recordDecisionsSchema.parse(input('  Evidence requested first '));
    expect(parsed.decisions.map((d) => d.reason)).toEqual([
      'Round 1 scorecard and evidence reviewed',
      'Evidence requested first',
    ]);
    for (const reason of ['', '   ', 'x'.repeat(NOTE_MAX + 1), undefined])
      expect(recordDecisionsSchema.safeParse(input(reason)).success).toBe(false);
    expect(recordDecisionsSchema.safeParse(input('x'.repeat(NOTE_MAX))).success).toBe(true);
  });

  it('Scenario: The old one-reason request is refused', () => {
    expect(
      recordDecisionsSchema.safeParse({ ...input('Evidence requested first'), reason: 'One for all' }).success,
    ).toBe(false);
  });

  it('Scenario: A starting reason is copied only into empty fields', () => {
    const reasons = { [HUDA]: 'Mandatory product judgement evidence requested first', b: '   ' };
    expect(copyToEmptyReasons(reasons, [SARA, HUDA, 'b'], 'Round 1 scorecard and evidence reviewed')).toEqual({
      [SARA]: 'Round 1 scorecard and evidence reviewed',
      [HUDA]: 'Mandatory product judgement evidence requested first',
      b: 'Round 1 scorecard and evidence reviewed',
    });
  });

  it('lists the members with no usable reason, in pack order', () => {
    const members = [{ candidateId: SARA }, { candidateId: HUDA }];
    expect(unreasoned(members, { [HUDA]: ' ' })).toEqual([SARA, HUDA]);
    expect(unreasoned(members, { [SARA]: 'a', [HUDA]: 'b' })).toEqual([]);
  });
});

const own = (name: string) => ({ rounds: [{ name }], source: 'job' as const });

// AIV-P1-287 "Round wording follows the round plan".
describe('nextRound', () => {
  const builtIn = { rounds: [{ name: null }, { name: null }, { name: null }], source: 'built_in' as const };
  it.each([
    ['Round 1 done, Round 2 planned', builtIn, [1], { n: 2, name: null }],
    ['no rounds planned and no interview', builtIn, [], null],
    ["the job's own plan, no interview yet", own('Phone screen'), [], { n: 1, name: 'Phone screen' }],
    ["the plan's last round already held", own('Panel'), [1], null],
    ['no plan the reader may see', null, [1], null],
  ] as const)('%s', (_, plan, rounds, next) => {
    expect(nextRound(plan, rounds)).toEqual(next);
  });
});

// AIV-P1-287 "Current scores beside the snapshot": the "now vs when added" rule.
describe('scoreNow', () => {
  const joined = { assessmentId: 'a1', backedScore: 0, upperBound: 67 };
  const latest = { id: 'a2', rubricVersionId: 'v2', backedScore: 31, upperBound: 70 };
  const rounds = new Map([['i1', { round: 1, roundName: null }]]);
  const at = new Date(0);
  const interview: HistoryStep = {
    kind: 'interview',
    interviewId: 'i1',
    at,
    actorId: null,
    from: 0,
    to: 31,
    fromUpper: null,
    changes: [],
  };

  it('a newer result with other scores: now, with the Round 1 scorecard as its cause', () => {
    expect(scoreNow(joined, latest, 'v2', interview, rounds)).toEqual({
      backedScore: 31,
      cause: { kind: 'interview', round: 1, roundName: null },
    });
  });

  it('a reassessment on new evidence names that cause; with none recorded, no cause', () => {
    const assessed = { kind: 'assessed', at, actorId: null, from: 0, to: 31, cause: 'evidence', count: 1 } as const;
    expect(scoreNow(joined, latest, 'v2', assessed, rounds)?.cause).toEqual({ kind: 'evidence' });
    expect(scoreNow(joined, latest, 'v2', undefined, rounds)?.cause).toBeNull();
  });

  it.each([
    ['the result they joined with', { ...latest, id: 'a1' }],
    ['the same backed score', { ...latest, backedScore: 0 }],
    ['another rubric version', { ...latest, rubricVersionId: 'v3' }],
    ['no result', null],
  ])('nothing beside the snapshot for %s', (_, current) => {
    expect(scoreNow(joined, current, 'v2', interview, rounds)).toBeNull();
  });
});

// AIV-P1-551: the "Links and access" badge.
const when = (iso: string) => new Date(iso);
describe('linkAccess', () => {
  it('counts the active links and the soonest of their expiries; expired and revoked ones count for nothing', () => {
    expect(
      linkAccess([
        { state: 'active', expiresAt: when('2026-12-30T00:00:00Z') },
        { state: 'revoked', expiresAt: when('2026-12-01T00:00:00Z') },
        { state: 'active', expiresAt: when('2026-12-20T00:00:00Z') },
        { state: 'expired', expiresAt: when('2026-11-01T00:00:00Z') },
      ]),
    ).toEqual({ active: 2, nextExpiry: when('2026-12-20T00:00:00Z') });
    expect(linkAccess([])).toEqual({ active: 0, nextExpiry: null });
  });
});
