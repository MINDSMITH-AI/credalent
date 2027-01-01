import { describe, expect, it } from 'vitest';
import {
  asksAboutWork,
  answeredAll,
  answersFor,
  askedSkills,
  canMove,
  claimGroups,
  competencyAsks,
  DEFAULT_FOLLOW_UP,
  inAskOrder,
  linkItem,
  followUpDueAt,
  followUpPolicy,
  followUpStep,
  notesOf,
  openClaims,
  portalOpen,
  REQUEST_STATUSES,
  requestState,
  splitProfileAnswer,
  spreadAnswers,
  submissionsOf,
  thingsAsked,
  wholeStatements,
  withSkillAsks,
  type PortalAnswer,
  type SkillAskRecord,
} from './request.ts';

const JOB = 'job-sae';
const item = (
  id: string,
  provenance: 'claim' | 'awaiting-defence' | 'corroborated' | 'submitted',
  competencyId: string,
  jobId = JOB,
  limit = 'CV statement only; nothing to inspect yet.',
) => ({
  id,
  excerpt: `excerpt ${id}`,
  provenance,
  strength: 'claim' as 'claim' | 'medium',
  limit,
  source: { kind: 'cv' as const },
  competencies: [{ jobId, competencyId, level: 3 }],
});

describe('Scenario: Only a person can send', () => {
  // SAFETY: mutation check: TRANSITIONS.draft.sent set to 'system' -> this test failed
  it('the system can never move a draft, or anything else, to sent', () => {
    for (const from of REQUEST_STATUSES) expect(canMove(from, 'sent', 'system'), from).toBe(false);
    expect(canMove('draft', 'sent', 'user')).toBe(true);
  });

  it.each([
    ['sent', 'opened', 'system', true],
    ['sent', 'answered', 'system', true],
    ['opened', 'answered', 'system', true],
    ['opened', 'quiet', 'system', true],
    ['quiet', 'answered', 'system', true],
    ['sent', 'opened', 'user', false],
    ['draft', 'opened', 'system', false],
    ['draft', 'answered', 'system', false],
    ['answered', 'quiet', 'system', false],
    ['draft', 'closed', 'user', true],
    ['answered', 'closed', 'user', true],
    ['sent', 'closed', 'system', false],
    ['closed', 'draft', 'user', false],
    ['closed', 'sent', 'user', false],
  ] as const)('%s → %s by %s: %s', (from, to, actor, expected) => {
    expect(canMove(from, to, actor)).toBe(expected);
  });
});

describe('Scenario: A draft names only open claims', () => {
  it("Sara's two open claims, on Cost and reliability and Arabic NLP, and nothing else", () => {
    const sara = [
      item('merchant', 'corroborated', 'c-llm'),
      item('cost', 'claim', 'c-cost'),
      item('arabic', 'awaiting-defence', 'c-arabic'),
      item('serve', 'submitted', 'c-python'),
      item('elsewhere', 'claim', 'c-cost', 'another-job'),
    ];
    expect(openClaims(JOB, sara)).toEqual([
      { competencyId: 'c-cost', itemId: 'cost', claim: 'excerpt cost' },
      { competencyId: 'c-arabic', itemId: 'arabic', claim: 'excerpt arabic' },
    ]);
  });

  // SAFETY: mutation check: dropped `!isInterviewFinding(item)` from openClaims -> this test failed (the note was asked for)
  it("an interviewer's Not shown is their finding, never an open claim; a mapped interview-note claim still is (AIV-P1-473)", () => {
    const finding = {
      ...item(
        'finding',
        'claim',
        'c-pay',
        JOB,
        "The interviewer's finding: not shown in the interview. It adds nothing to what is backed by evidence.",
      ),
      source: { kind: 'interview_note' as const },
    };
    const mapped = { ...item('notes', 'claim', 'c-judgement'), source: { kind: 'interview_note' as const } };
    expect(openClaims(JOB, [finding, mapped]).map((c) => c.itemId)).toEqual(['notes']);
  });

  it('one line per competency: a second claim on the same competency adds none', () => {
    expect(openClaims(JOB, [item('a', 'claim', 'c-cost'), item('b', 'claim', 'c-cost')])).toHaveLength(1);
  });

  // AIV-P1-800. SAFETY: mutation check: read `open` in its own order -> this test failed (asked about "Arabic (native)")
  it('asks about work before a bare language, and about the language when there is nothing else', () => {
    const bare = { ...item('bare', 'claim', 'c-arabic'), excerpt: 'Arabic (native)' };
    const work = { ...item('work', 'claim', 'c-arabic'), excerpt: 'Wrote 300 Arabic support prompts for a bank' };
    expect(openClaims(JOB, [bare, work]).map((c) => c.itemId)).toEqual(['work']);
    expect(openClaims(JOB, [bare]).map((c) => c.itemId)).toEqual(['bare']);
  });

  // SAFETY: mutation check: removed `item.limit !== CV_ROLE_LIMIT` from openClaims -> this test failed
  it("a CV role line is not asked for: its competency's line is the work claim below it (AIV-P1-173)", () => {
    const role = 'Role listed on the CV; a job held, not work to inspect.';
    const hessa = [
      item('qa-role', 'claim', 'c-tests', JOB, role),
      item('checkout-suite', 'claim', 'c-tests'),
      item('only-role', 'claim', 'c-exploratory', JOB, role),
    ];
    expect(openClaims(JOB, hessa)).toEqual([
      { competencyId: 'c-tests', itemId: 'checkout-suite', claim: 'excerpt checkout-suite' },
    ]);
  });

  // SAFETY: mutation check: dropped `!shown.has(link.competencyId)` from openClaims -> these tests failed
  it.each([
    ['submitted', 'medium', 3, false],
    ['corroborated', 'strong', 3, false],
    ['submitted', 'supporting', 3, true],
    ['submitted', 'medium', 0, true],
    ['contradictory', 'medium', 3, true],
    ['claim', 'medium', 3, true],
  ] as const)('a claim beside %s %s work at level %i is asked: %s', (provenance, strength, level, asked) => {
    const onFile = {
      ...item('work', 'submitted', 'c-cost'),
      provenance,
      strength,
      competencies: [{ jobId: JOB, competencyId: 'c-cost', level }],
    };
    const claim = item('cv', 'claim', 'c-cost');
    expect(openClaims(JOB, [claim, onFile]).some((c) => c.itemId === 'cv')).toBe(asked);
  });

  it('a claim on two competencies is still asked for the one nothing shows', () => {
    const work = { ...item('work', 'submitted', 'c-cost'), strength: 'medium' as const };
    const both = {
      ...item('cv', 'claim', 'c-cost'),
      competencies: ['c-cost', 'c-llm'].map((competencyId) => ({ jobId: JOB, competencyId, level: 3 })),
    };
    expect(openClaims(JOB, [both, work]).map((c) => c.competencyId)).toEqual(['c-llm']);
  });

  it('work shown for another job, or for another competency, hides no claim', () => {
    const work = (competencyId: string, jobId: string) => ({
      ...item(`work-${competencyId}-${jobId}`, 'submitted', competencyId, jobId),
      strength: 'medium' as const,
    });
    const items = [item('cv', 'claim', 'c-cost'), work('c-cost', 'another-job'), work('c-llm', JOB)];
    expect(openClaims(JOB, items).map((c) => c.itemId)).toEqual(['cv']);
  });

  it('Hessa, with no open claims, has nothing to request', () => {
    expect(openClaims(JOB, [item('checkout', 'corroborated', 'c-tests')])).toEqual([]);
  });
});

describe('Scenario: A claim that maps to two competencies is asked once (AIV-P1-172)', () => {
  const RAG = 'Built and run the retrieval-augmented support assistant…';
  const items = [
    { competencyId: 'c-llm', itemId: 'huda-rag', claim: RAG },
    { competencyId: 'c-arabic', itemId: 'huda-arabic', claim: 'Bilingual Arabic evaluation.' },
    { competencyId: 'c-search', itemId: 'huda-rag', claim: RAG },
  ];

  it('one item per claim sentence, naming every competency, in the request order', () => {
    expect(claimGroups(items)).toEqual([
      { itemId: 'huda-rag', claim: RAG, competencyIds: ['c-llm', 'c-search'], sourceId: null, wording: null },
      {
        itemId: 'huda-arabic',
        claim: 'Bilingual Arabic evaluation.',
        competencyIds: ['c-arabic'],
        sourceId: null,
        wording: null,
      },
    ]);
    // Two stored items with the same sentence are still one ask.
    expect(
      claimGroups([
        { competencyId: 'c-llm', itemId: 'huda-rag', claim: RAG },
        { competencyId: 'c-search', itemId: 'other', claim: RAG },
      ]),
    ).toHaveLength(1);
  });

  it("the candidate's one answer is saved for each of the claim's competencies, so the request is answered whole", () => {
    const given = [
      answer('c-llm', { link: 'https://work.credalent.example/rag' }),
      answer('c-arabic', { interview: true }),
    ];
    const spread = spreadAnswers(items, given);
    expect(spread.map((a) => [a.competencyId, a.link])).toEqual([
      ['c-llm', 'https://work.credalent.example/rag'],
      ['c-search', 'https://work.credalent.example/rag'],
      ['c-arabic', null],
    ]);
    expect(answeredAll(items, spread)).toBe(true);
    // An answer against a claim's second competency is not spread: answersFor refuses it given twice.
    expect(answersFor(items, spreadAnswers(items, [...given, answer('c-search')]))).toBeNull();
  });
});

const cited = (id: string, excerpt: string, competencyId: string) => ({
  ...item(id, 'claim', competencyId),
  excerpt,
});

describe('Scenario: One line is asked once (AIV-P1-783)', () => {
  const WHOLE = 'Rebuilt the nightly export so that finance could close the month two days earlier.';
  const PARTS = ['Rebuilt the nightly export', 'so that finance could close the month', 'two days earlier'];
  const whole = cited('whole', WHOLE, 'c-whole');
  const parts = PARTS.map((part, i) => cited(`part${i}`, part, `c-part${i}`));

  // SAFETY: mutation check: quoted each item's own excerpt in openClaims -> these tests failed (four asks, then two)
  it.each([
    ['last', [...parts, whole]],
    ['first', [whole, ...parts]],
  ])('two merged CVs hold it once whole and once in parts, the whole one %s: one item, quoted whole', (_, items) => {
    const claims = openClaims(JOB, items);
    const groups = claimGroups(claims);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ claim: WHOLE, itemId: 'whole' });
    expect(groups[0]?.competencyIds.toSorted()).toEqual(['c-part0', 'c-part1', 'c-part2', 'c-whole']);
    // Her one answer is every competency's.
    const [first] = groups[0]?.competencyIds ?? [];
    expect(answeredAll(claims, spreadAnswers(claims, [answer(first ?? '', { interview: true })]))).toBe(true);
  });

  it('is quoted whole though every competency asked about rests on a part', () => {
    const claims = openClaims(JOB, [
      cited('part0', PARTS[0] ?? '', 'c-export'),
      cited('part1', PARTS[1] ?? '', 'c-finance'),
      cited('whole', WHOLE, 'c-export'),
    ]);
    expect(claims).toEqual([
      { competencyId: 'c-export', itemId: 'whole', claim: WHOLE },
      { competencyId: 'c-finance', itemId: 'whole', claim: WHOLE },
    ]);
    expect(claimGroups(claims)).toHaveLength(1);
  });

  it('case, spacing and punctuation do not make a second line; which text is kept never depends on the order', () => {
    const same = ['Cut cost per request by 40%', 'cut  cost per request, by 40%.'];
    for (const order of [same, same.toReversed()])
      expect(new Set(wholeStatements(order).values())).toEqual(new Set(['Cut cost per request by 40%']));
  });

  it('keeps two statements apart: a word or two inside a sentence, C and C++, a number that only starts alike', () => {
    const apart = [
      'Python services',
      'Built Python services for the bank',
      'C',
      'C++',
      'C#',
      'Led a team of 5',
      'Led a team of 50',
    ];
    expect(new Set(wholeStatements(apart).values()).size).toBe(apart.length);
  });
});

const skill = (skillKey: string, competencies: string[]) => ({
  source: 'platform',
  skillKey,
  name: skillKey,
  competencies,
  levelNeeded: 4,
  levels: [null, null, null, `Shows ${skillKey} at level 4`, null],
});

const record = (over: Partial<SkillAskRecord>): SkillAskRecord => ({
  candidateId: 'priya',
  status: 'sent',
  sentAt: new Date('2026-12-21T09:00:00Z'),
  ingestedAt: null,
  skills: [{ id: 'platform:retrieval', name: 'Retrieval', ask: 'x' }],
  answer: null,
  ...over,
});

describe('Feature: Ask a candidate with nothing on file for evidence (AIV-P1-466, AIV-P1-455)', () => {
  const rubric = [
    { id: 'c-board', evidenceExpected: 'Board updates the candidate presented.', type: 'desirable' as const },
    { id: 'c-lead', evidenceExpected: 'Teams the candidate built or led.', type: 'mandatory' as const },
    { id: 'c-outcomes', evidenceExpected: 'Metrics the candidate owned.', type: 'mandatory' as const },
  ];

  // SAFETY: mutation check: competencyAsks returned [] (the old "nothing rests on a claim" rule) -> this test failed
  it('Scenario: with no claim, one ask per competency nothing on file speaks to, mandatory first, in rubric order', () => {
    const roleLine = item('role', 'claim', 'c-outcomes');
    expect(competencyAsks(JOB, rubric, [roleLine], [])).toEqual([
      { competencyId: 'c-lead', itemId: null, claim: 'Teams the candidate built or led.' },
      { competencyId: 'c-board', itemId: null, claim: 'Board updates the candidate presented.' },
    ]);
    // An item linked only to another job is not on file for this one.
    expect(competencyAsks(JOB, rubric, [item('x', 'claim', 'c-lead', 'other-job')], [])).toHaveLength(3);
  });

  it('Scenario: beside an open claim a desirable competency is not asked about', () => {
    const stored = [item('k1', 'claim', 'c-lead'), item('k2', 'claim', 'c-outcomes')];
    expect(competencyAsks(JOB, rubric, stored, openClaims(JOB, stored))).toEqual([]);
  });

  describe('AIV-P1-564: asking by skill, once', () => {
    const named = rubric.map((c) => ({ ...c, name: c.id }));

    it('asks on the first rubric competency the skill sits under, joining an item already there', () => {
      const items = withSkillAsks(
        [{ competencyId: 'c-lead', itemId: 'k1', claim: 'Led a team' }],
        [skill('retrieval', ['c-outcomes', 'c-lead']), skill('rerank', ['c-outcomes']), skill('off', ['gone'])],
        named,
      );
      expect(items).toEqual([
        {
          competencyId: 'c-lead',
          itemId: 'k1',
          claim: 'Led a team',
          skills: [{ id: 'platform:retrieval', name: 'retrieval', ask: 'Shows retrieval at level 4' }],
        },
        {
          competencyId: 'c-outcomes',
          itemId: null,
          claim: '',
          skills: [{ id: 'platform:rerank', name: 'rerank', ask: 'Shows rerank at level 4' }],
        },
      ]);
    });

    it('reads requested, submitted and declined, and nothing from a draft never sent', () => {
      expect(askedSkills([record({ status: 'draft', sentAt: null })])).toEqual([]);
      expect(askedSkills([record({})])).toMatchObject([{ state: 'requested', assessed: false }]);
      // Closed with nothing back was still asked: never offered again.
      expect(askedSkills([record({ status: 'closed' })])).toMatchObject([{ state: 'requested' }]);
      // Answers saved for later are not sent.
      const answer = { given: true, interview: false, at: new Date('2026-12-22T09:00:00Z') };
      expect(askedSkills([record({ status: 'opened', answer })])).toMatchObject([{ state: 'requested' }]);
      expect(askedSkills([record({ status: 'answered', answer })])).toMatchObject([
        { state: 'submitted', at: answer.at },
      ]);
      expect(
        askedSkills([record({ status: 'answered', answer: { ...answer, given: false, interview: true } })]),
      ).toMatchObject([{ state: 'declined' }]);
    });
  });

  // AIV-P1-564: the audit found a request skipped every uncovered must-have whenever any claim was open.
  it('Scenario: every unmet must-have is asked in the same request, claim or no claim', () => {
    const stored = [item('k1', 'claim', 'c-lead')];
    expect(competencyAsks(JOB, rubric, stored, openClaims(JOB, stored)).map((a) => a.competencyId)).toEqual([
      'c-outcomes',
    ]);
  });

  it('Scenario: nothing to request when every competency has something on file', () => {
    const all = rubric.map((c) => item(c.id, 'corroborated', c.id));
    expect(competencyAsks(JOB, rubric, all, [])).toEqual([]);
  });

  it('a competency ask is its own group, never merged with a claim of the same words', () => {
    const words = 'Teams the candidate built or led.';
    expect(
      claimGroups([
        { competencyId: 'c-lead', itemId: null, claim: words },
        { competencyId: 'c-outcomes', itemId: 'k1', claim: words },
        { competencyId: 'c-board', itemId: null, claim: words },
      ]),
    ).toEqual([
      { itemId: null, claim: words, competencyIds: ['c-lead'], sourceId: null, wording: null },
      { itemId: 'k1', claim: words, competencyIds: ['c-outcomes'], sourceId: null, wording: null },
      { itemId: null, claim: words, competencyIds: ['c-board'], sourceId: null, wording: null },
    ]);
  });
});

describe('Scenario: Default follow-up policy', () => {
  it('follows up automatically after 2 days, at most twice', () => {
    expect(DEFAULT_FOLLOW_UP).toEqual({ afterDays: 2, maxCount: 2 });
  });

  it("the workspace's settings give the policy, capped at the database's two reminders (AIV-P1-107)", () => {
    expect(followUpPolicy({ evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 })).toEqual({
      afterDays: 3,
      maxCount: 1,
    });
    expect(followUpPolicy({ evidenceFollowUpAfterDays: 7, evidenceFollowUpMax: 3 })).toEqual({
      afterDays: 7,
      maxCount: 2,
    });
    expect(followUpPolicy({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 0 })).toEqual({
      afterDays: 2,
      maxCount: 0,
    });
  });
});

const answer = (competencyId: string, over: Partial<PortalAnswer> = {}): PortalAnswer => ({
  competencyId,
  link: null,
  fileId: null,
  interview: false,
  ...over,
});

describe('the upload portal (AIV-P1-041)', () => {
  const at = new Date('2026-11-28T10:00:00Z');
  const later = new Date('2026-12-28T10:00:00Z');
  const items = [{ competencyId: 'c1' }, { competencyId: 'c2' }];

  // SAFETY: mutation check: dropped the expiry comparison from portalOpen -> this test failed
  it('Scenario: Expired or wrong link: a link opens only within its days, while the request waits for an answer', () => {
    expect(portalOpen('sent', later, at)).toBe(true);
    expect(portalOpen('opened', later, at)).toBe(true);
    expect(portalOpen('quiet', later, at)).toBe(true);
    expect(portalOpen('sent', at, at)).toBe(false);
    for (const status of ['draft', 'answered', 'closed'] as const) expect(portalOpen(status, later, at)).toBe(false);
  });

  // SAFETY: mutation check: answersFor returned the answers unchecked -> this test failed
  it("keeps answers only for the request's own items, once each", () => {
    expect(answersFor(items, [answer('c1'), answer('c2')])).toHaveLength(2);
    expect(answersFor(items, [answer('c3')])).toBeNull();
    expect(answersFor(items, [answer('c1'), answer('c1')])).toBeNull();
  });

  it('Scenario: Choosing to discuss in the interview: that item needs no link or file; every other needs one', () => {
    const interview = answer('c1', { interview: true });
    expect(answeredAll(items, [interview, answer('c2', { link: 'https://work.credalent.example/eval' })])).toBe(true);
    expect(answeredAll(items, [interview, answer('c2', { fileId: 'f1' })])).toBe(true);
    expect(answeredAll(items, [interview, answer('c2')])).toBe(false);
    expect(answeredAll(items, [interview])).toBe(false);
  });

  // AIV-P1-210: the listed-profile item, keyed by its expansion id, takes a link or the interview choice, never a file.
  it('splits the listed-profile answer from the claim answers, once and with no file', () => {
    const repo = answer('e1', { link: 'https://github.com/maria-santos-credalent-example/rag-eval-harness' });
    expect(splitProfileAnswer('e1', [answer('c1'), repo])).toEqual({ claims: [answer('c1')], profile: repo });
    expect(splitProfileAnswer('e1', [answer('c1')])).toEqual({ claims: [answer('c1')], profile: null });
    // No profile item on the request: an answer keyed e1 stays with the claims, where answersFor refuses it.
    expect(splitProfileAnswer(null, [repo])).toEqual({ claims: [repo], profile: null });
    expect(splitProfileAnswer('e1', [repo, repo])).toBeNull();
    expect(splitProfileAnswer('e1', [answer('e1', { fileId: 'f1' })])).toBeNull();
  });

  it('Scenario Outline: the listed-profile slot is answered by a link or the interview choice, not left empty', () => {
    const only = [{ competencyId: 'e1' }];
    expect(answeredAll(only, [])).toBe(false);
    expect(answeredAll(only, [answer('e1')])).toBe(false);
    expect(answeredAll(only, [answer('e1', { link: 'https://github.com/x-credalent-example/repo' })])).toBe(true);
    expect(answeredAll(only, [answer('e1', { interview: true })])).toBe(true);
  });

  // SAFETY: mutation check: dropped the note check from answersFor -> this test failed (a 2,001-character note kept)
  it('Scenario: The upload page note (AIV-P1-286): a note answers an item; it is kept trimmed, 1 to 2,000 characters', () => {
    expect(answeredAll(items, [answer('c1', { note: 'I built it.' }), answer('c2', { interview: true })])).toBe(true);
    expect(answersFor(items, [answer('c1', { note: 'x'.repeat(2000) })])).toHaveLength(1);
    expect(answersFor(items, [answer('c1', { note: 'x'.repeat(2001) })])).toBeNull();
    expect(answersFor(items, [answer('c1', { note: ' padded ' })])).toBeNull();
    expect(answersFor(items, [answer('c1', { note: '' })])).toBeNull();
    // The listed profile takes no note.
    expect(splitProfileAnswer('e1', [answer('e1', { note: 'My repo.' })])).toBeNull();
  });

  it('notesOf: each note once, with every competency it was given for', () => {
    expect(
      notesOf([
        answer('c1', { note: 'Same.' }),
        answer('c2', { note: 'Same.' }),
        answer('c3'),
        answer('c4', { note: null }),
      ]),
    ).toEqual([{ note: 'Same.', competencyIds: ['c1', 'c2'] }]);
  });
});

// AIV-P1-040: the follow-up slots of a sent request.
describe('followUpStep', () => {
  it('reminds twice under the default policy, flags quiet after, then does nothing', () => {
    expect([1, 2, 3, 4].map((slot) => followUpStep(DEFAULT_FOLLOW_UP.maxCount, slot))).toEqual([
      'remind',
      'remind',
      'quiet',
      null,
    ]);
  });

  it('with follow-up off, the first slot flags quiet and nothing reminds', () => {
    expect([1, 2].map((slot) => followUpStep(0, slot))).toEqual(['quiet', null]);
  });

  it('falls due every interval from the send: 12, 14 and 16 Nov for a request sent on 10 Nov', () => {
    const sentAt = new Date('2026-11-10T09:00:00.000Z');
    expect([1, 2, 3].map((slot) => followUpDueAt(sentAt, 2, slot).toISOString().slice(0, 10))).toEqual([
      '2026-11-12',
      '2026-11-14',
      '2026-11-16',
    ]);
  });
});

const a = (competencyId: string, over: Partial<PortalAnswer> = {}): PortalAnswer => ({
  competencyId,
  link: null,
  fileId: null,
  interview: false,
  ...over,
});

describe('submissionsOf (AIV-P1-042)', () => {
  it('reads each file and link once, with every competency it was given for, and lists what waits for the interview', () => {
    const { sent, deferred } = submissionsOf([
      a('c-cost', { fileId: 'f1', link: 'https://work.credalent.example/sara/cost' }),
      a('c-llm', { fileId: 'f1' }),
      a('c-arabic', { interview: true }),
    ]);
    expect(sent).toEqual([
      { fileId: 'f1', link: null, competencyIds: ['c-cost', 'c-llm'] },
      { fileId: null, link: 'https://work.credalent.example/sara/cost', competencyIds: ['c-cost'] },
    ]);
    expect(deferred).toEqual(['c-arabic']);
  });
});

const askOf = (competencyId: string) => ({ competencyId, itemId: null });
const claimOf = (competencyId: string) => ({ competencyId, itemId: `i-${competencyId}` });

// AIV-P1-466: the store returns items by competency id; the preview and the upload page show them as the rubric orders.
describe('inAskOrder', () => {
  // SAFETY: mutation check: returned the items as stored (no sort) -> this test failed
  it('keeps the claims first, then the asks, mandatory first, heaviest, in rubric order; unknown ones as stored, last', () => {
    const rubric = [
      { id: 'c-a', type: 'desirable', weightPercent: 30 },
      { id: 'c-b', type: 'mandatory', weightPercent: 20 },
      { id: 'c-c', type: 'mandatory', weightPercent: 40 },
    ];
    expect(
      inAskOrder([askOf('c-a'), claimOf('c-z'), askOf('c-b'), claimOf('c-y'), askOf('c-c'), askOf('c-x')], rubric).map(
        (i) => i.competencyId,
      ),
    ).toEqual(['c-z', 'c-y', 'c-c', 'c-b', 'c-a', 'c-x']);
  });
});

// AIV-P1-500: the third item kind, for a CV link Credalent could not open.
describe('linkItem (AIV-P1-500)', () => {
  it('is keyed by its source, names no claim or competency, and reads its address only when shown', () => {
    expect(linkItem('s-cv')).toEqual({ competencyId: 's-cv', itemId: null, claim: '', sourceId: 's-cv' });
    expect(linkItem('s-cv', 'https://portfolio.credalent.example/tarek/gone').claim).toBe(
      'https://portfolio.credalent.example/tarek/gone',
    );
  });

  it('comes after the claims and the asks, whatever the rubric says, and is never taken for an ask', () => {
    const rubric = [{ id: 'c-a', type: 'mandatory', weightPercent: 10 }];
    const items = [linkItem('s-cv'), askOf('c-a'), claimOf('c-z'), askOf('c-off-rubric')];
    expect(inAskOrder(items, rubric).map((i) => i.competencyId)).toEqual(['c-z', 'c-a', 'c-off-rubric', 's-cv']);
    const claims = items.map((i) => ({ claim: '', ...i }));
    expect(claimGroups(claims).map((g) => [g.competencyIds[0], g.sourceId])).toEqual([
      ['s-cv', 's-cv'],
      ['c-a', null],
      ['c-z', null],
      ['c-off-rubric', null],
    ]);
  });

  it('is answered like any item, against its source id, and answeredAll needs it answered', () => {
    const items = [linkItem('s-cv')];
    const given = { competencyId: 's-cv', link: 'https://work.credalent.example/a', fileId: null, interview: false };
    expect(answersFor(items, [given])).toEqual([given]);
    expect(answersFor(items, [{ ...given, competencyId: 'c-other' }])).toBeNull();
    expect(answeredAll(items, [])).toBe(false);
    expect(answeredAll(items, [given])).toBe(true);
  });
});

/** A CV role line, as the CV reading records one. */
const cv = (id: string, excerpt: string) => ({
  ...item(id, 'claim', 'c-role'),
  excerpt,
  limit: 'Role listed on the CV; a job held, not work to inspect.',
});

describe('AIV-P1-689: a readable request, ordered by weight, with no employment history', () => {
  // SAFETY: mutation check: left the claims as stored in inAskOrder -> this test failed
  it('lists the claims heaviest competency first', () => {
    const rubric = [
      { id: 'c-light', type: 'mandatory', weightPercent: 10 },
      { id: 'c-heavy', type: 'mandatory', weightPercent: 40 },
    ];
    const items = ['c-light', 'c-heavy'].map((competencyId) => ({ competencyId, itemId: `i-${competencyId}` }));
    expect(inAskOrder(items, rubric).map((i) => i.competencyId)).toEqual(['c-heavy', 'c-light']);
  });

  // SAFETY: mutation check: dropped `!employment(item.excerpt)` from openClaims -> this test failed
  it('asks for no repository to prove a job held: a quote of a role line, with or without its employer, is skipped', () => {
    const title = 'Senior QA Engineer';
    const role = {
      ...item('role', 'claim', 'c-tests'),
      excerpt: title,
      dateExcerpt: '2019 to 2023',
      limit: 'Role listed on the CV; a job held, not work to inspect.',
    };
    const quote = (id: string, competency: string, excerpt: string) => ({ ...item(id, 'claim', competency), excerpt });
    const held = [
      title,
      `${title} at Example Labs`,
      `${title} at Example Labs, Jan 2019 to Present`,
      `${title}, 2019 to 2023`,
      `${title} | 2019 - 2023`,
    ];
    expect(
      openClaims(JOB, [role, ...held.map((excerpt, i) => quote(`held-${i}`, `c-${i}`, excerpt))]).map((c) => c.claim),
    ).toEqual([]);
  });

  it('errs towards asking: work after a title, or a word the title merely contains, is still asked about', () => {
    const work = [
      'Senior Engineer: Migrated 200 Services to Kubernetes',
      'Senior Engineer - Built Kafka Pipelines',
      'QA Lead, Automated Checkout Regression',
      'QA Lead at Example Labs built the release gate',
      'QA Lead at Example Labs. Built Kafka Pipelines.',
      'Java',
      'Payments',
    ];
    const claims = openClaims(JOB, [
      ...['Senior Engineer', 'QA Lead', 'JavaScript Developer', 'Senior Engineer, Payments Platform'].map((r, i) =>
        cv(`role-${i}`, r),
      ),
      ...work.map((excerpt, i) => ({ ...item(`w${i}`, 'claim', `c-${i}`), excerpt })),
    ]);
    expect(claims.map((c) => c.claim)).toEqual(work);
  });
});

describe('requestState: the one status chip (AIV-P2-163)', () => {
  const SENT = new Date('2026-12-20T09:00:00.000Z');
  const EXPIRES = new Date(SENT.getTime() + 30 * 86_400_000);
  const before = new Date(EXPIRES.getTime() - 1);
  const email = { status: 'sent', sentChannel: 'email' } as const;
  it('a draft, an answer and a close are what they are, whatever the link', () => {
    expect(requestState({ status: 'draft', sentChannel: 'email' }, null, SENT)).toBe('draft');
    expect(requestState({ status: 'closed', sentChannel: 'link' }, EXPIRES, EXPIRES)).toBe('closed');
    // Answered before the link ran out, read after: still Answered, never Expired.
    expect(requestState({ status: 'answered', sentChannel: 'link' }, EXPIRES, new Date('2027-01-20'))).toBe('answered');
  });
  it('a sent request says how it went: by email or by link', () => {
    expect(requestState(email, EXPIRES, SENT)).toBe('sentByEmail');
    expect(requestState({ status: 'sent', sentChannel: 'link' }, EXPIRES, SENT)).toBe('sentByLink');
    expect(requestState({ status: 'opened', sentChannel: 'link' }, EXPIRES, before)).toBe('opened');
    expect(requestState({ status: 'quiet', sentChannel: 'email' }, EXPIRES, before)).toBe('quiet');
  });
  it('Expired from the moment the link stops opening (expires_at), never a millisecond before', () => {
    for (const status of ['sent', 'opened', 'quiet'] as const) {
      expect(requestState({ status, sentChannel: 'link' }, EXPIRES, before)).not.toBe('expired');
      expect(requestState({ status, sentChannel: 'link' }, EXPIRES, EXPIRES)).toBe('expired');
      expect(portalOpen(status, EXPIRES, EXPIRES)).toBe(false);
    }
    expect(requestState(email, EXPIRES, new Date('2027-01-20'))).toBe('expired');
  });
  it('Not delivered while still sent, before Expired; once opened the failure no longer shows', () => {
    expect(requestState({ ...email, deliveryFailure: 'bounced' }, EXPIRES, SENT)).toBe('notDelivered');
    expect(requestState({ ...email, deliveryFailure: 'failed' }, EXPIRES, EXPIRES)).toBe('notDelivered');
    expect(requestState({ status: 'opened', sentChannel: 'email', deliveryFailure: 'bounced' }, EXPIRES, SENT)).toBe(
      'opened',
    );
  });
});

describe('asksAboutWork: the held-applicant rule (AIV-P2-160, AIV-P2-163)', () => {
  const none = { items: [], listedProfile: null, loginSourceId: null };
  it('a request of only questions and practical facts asks about nothing that scores', () => {
    expect(asksAboutWork(none)).toBe(false);
  });
  it('a claim, a competency ask, a CV link, the listed profile or a login to confirm each asks about the work', () => {
    expect(asksAboutWork({ ...none, items: [{ competencyId: 'c', itemId: null, claim: 'x' }] })).toBe(true);
    expect(asksAboutWork({ ...none, listedProfile: { expansionId: 'e', login: 'saradev' } })).toBe(true);
    expect(asksAboutWork({ ...none, loginSourceId: 's' })).toBe(true);
  });
});

describe('thingsAsked: what My applications counts (AIV-P2-229)', () => {
  const none = { items: [], confirmLogin: null, questions: [], facts: [] };
  it.each([
    ['the "Practical facts" block', { ...none, facts: ['notice'] }, 1],
    [
      'the "Practical facts" block asking for notice period, location and shifts',
      { ...none, facts: ['notice', 'location', 'shifts'] },
      1,
    ],
    ['two questions and the "Practical facts" block', { ...none, questions: ['q1', 'q2'], facts: ['salary'] }, 3],
    [
      'two items, the login to confirm and a question',
      { items: ['a', 'b'], confirmLogin: {}, questions: ['q'], facts: [] },
      4,
    ],
  ])('a request holding only %s asks for %i', (_, view, count) => {
    expect(thingsAsked(view)).toBe(count);
  });
});
