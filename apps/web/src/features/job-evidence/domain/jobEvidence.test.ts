import { describe, expect, it } from 'vitest';
import {
  columnOrder,
  noRequestKey,
  nothingBacked,
  readyForNext,
  requestLine,
  byBiggestGap,
  coverage,
  evidenceStats,
  inFilter,
  requestGroup,
  skillState,
  nextAction,
  selectable,
  skillGroups,
  triSplit,
  toggleScope,
  visibleRows,
  type EvidenceColumn,
  type EvidenceRow,
  type RequestLine,
} from './jobEvidence.ts';

// AIV-P1-105: the Evidence page's rules. Synthetic cast and ids only (docs/00-product/personas.md).
const COLUMNS: EvidenceColumn[] = [
  { competencyId: 'llm', name: 'LLM systems in production', needed: 4, weightPercent: 50 },
  { competencyId: 'retrieval', name: 'Retrieval and evaluation', needed: 4, weightPercent: 30 },
  { competencyId: 'arabic', name: 'Arabic and bilingual NLP', needed: 2, weightPercent: 20 },
];
const row = (personId: string, cells: EvidenceRow['cells']): EvidenceRow => ({
  personId,
  name: personId,
  cells,
  nothingBacked: false,
  needsMet: false,
});

// The numeric redesign: weights 50 / 30 / 20.
describe('CV covers, Backed and To verify', () => {
  // SAFETY: mutation check: `backed` counting a claim as supported -> this test failed (backed read 100 for three claims)
  it('counts a claim in CV covers and never in Backed', () => {
    const claims = { cells: { llm: 'claim', retrieval: 'claim', arabic: 'claim' } } as const;
    expect(coverage(COLUMNS, claims)).toEqual({ covers: 100, backed: 0, toVerify: 100 });
  });
  it('weights each skill: backed, claimed and not mentioned', () => {
    // llm backed (50), retrieval claimed (30), arabic not mentioned (20).
    expect(coverage(COLUMNS, { cells: { llm: 'medium', retrieval: 'claim', arabic: null } })).toEqual({
      covers: 80,
      backed: 50,
      toVerify: 30,
    });
  });
  it('divides by the weights’ sum, and reads 0 for a rubric with none', () => {
    const half = COLUMNS.map((c) => ({ ...c, weightPercent: c.weightPercent / 2 }));
    expect(coverage(half, { cells: { llm: 'strong' } }).backed).toBe(50);
    expect(coverage([], { cells: {} })).toEqual({ covers: 0, backed: 0, toVerify: 0 });
  });
  it('draws strength as three squares', () => {
    expect((['strong', 'medium', 'supporting', 'claim', null] as const).map((s) => skillState(s))).toEqual([
      'supported',
      'supported',
      'supported',
      'claimed',
      'none',
    ]);
  });
});

const asked = (personId: string, cells: EvidenceRow['cells'], request: EvidenceRow['request']) => ({
  ...row(personId, cells),
  ...(request && { request }),
});

describe('biggest gap first, the filters and the stats', () => {
  const rows = [
    asked(
      'proved',
      { llm: 'strong', retrieval: 'strong', arabic: 'strong' },
      { status: 'answered', sentAt: null, state: 'answered' },
    ),
    asked('claims', { llm: 'claim', retrieval: 'claim', arabic: 'claim' }, { status: 'none' }),
    asked('mixed', { llm: 'claim', retrieval: 'strong' }, { status: 'quiet', sentAt: null, state: 'quiet' }),
    asked(
      'claims2',
      { llm: 'claim', retrieval: 'claim', arabic: 'claim' },
      { status: 'draft', sentAt: null, state: 'draft' },
    ),
  ];
  it('sorts by what is left to verify, ties in ranking order, and keeps everyone', () => {
    expect(byBiggestGap(COLUMNS, rows).map((r) => r.personId)).toEqual(['claims', 'claims2', 'mixed', 'proved']);
  });
  it('groups requests: draft and none are not asked, answered is replied, the rest wait', () => {
    expect(rows.map(requestGroup)).toEqual(['replied', 'notAsked', 'waiting', 'notAsked']);
    expect(requestGroup(row('owner', {}))).toBeNull();
    expect(rows.filter((r) => inFilter(r, 'notAsked'))).toHaveLength(2);
    expect(rows.filter((r) => inFilter(r, 'all'))).toHaveLength(4);
  });
  it('averages to one decimal, counts requests, and is null with nobody', () => {
    expect(evidenceStats(byBiggestGap(COLUMNS, rows))).toEqual({
      covers: 95,
      backed: 32.5,
      notAsked: 2,
      drafts: 1,
      waiting: 1,
      undelivered: 0,
      replied: 1,
    });
    expect(evidenceStats([])).toMatchObject({ covers: null, backed: null, notAsked: 0 });
  });
});

const line = (id: string) => requestLine(REQUESTS, id);
const REQUESTS = [
  {
    id: 'q1',
    candidateId: 'omar',
    status: 'sent' as const,
    sentAt: new Date('2026-11-10T06:00:00.000Z'),
    followUpsSent: 0,
    state: 'sentByEmail' as const,
    expiresAt: null,
  },
  {
    id: 'q2',
    candidateId: 'priya',
    status: 'sent' as const,
    sentAt: new Date('2026-11-10T06:00:00.000Z'),
    followUpsSent: 0,
    state: 'notDelivered' as const,
    expiresAt: null,
  },
];
describe('a request whose email did not arrive (AIV-P1-497)', () => {
  const sent = new Date('2026-11-10T06:00:00.000Z');
  it('is counted as "not delivered", apart from "waiting"', () => {
    expect(line('priya')).toEqual({ status: 'sent', sentAt: sent.toISOString(), state: 'notDelivered' });
    expect(line('omar')).toEqual({ status: 'sent', sentAt: sent.toISOString(), state: 'sentByEmail' });
    const rows = ['omar', 'priya'].map((id) => ({ ...row(id, {}), request: line(id) }));
    expect(evidenceStats(byBiggestGap(COLUMNS, rows))).toMatchObject({ waiting: 1, undelivered: 1 });
    expect(rows.map(requestGroup)).toEqual(['waiting', 'undelivered']);
  });
});

describe('the request line', () => {
  const sent = new Date('2026-11-10T06:00:00.000Z');
  it('says where the open request stands, with its send time, and "none" with none open', () => {
    const requests = [
      {
        id: 'q1',
        candidateId: 'omar',
        status: 'quiet' as const,
        sentAt: sent,
        followUpsSent: 2,
        state: 'quiet' as const,
        expiresAt: null,
      },
      {
        id: 'q2',
        candidateId: 'priya',
        status: 'draft' as const,
        sentAt: null,
        followUpsSent: 0,
        state: 'draft' as const,
        expiresAt: null,
      },
    ];
    expect(requestLine(requests, 'omar')).toEqual({ status: 'quiet', sentAt: sent.toISOString(), state: 'quiet' });
    expect(requestLine(requests, 'priya')).toEqual({ status: 'draft', sentAt: null, state: 'draft' });
    expect(requestLine(requests, 'arjun')).toEqual({ status: 'none' });
    expect(
      requestLine(
        [
          {
            id: 'q3',
            candidateId: 'arjun',
            status: 'closed',
            sentAt: sent,
            followUpsSent: 0,
            state: 'closed',
            expiresAt: null,
          },
        ],
        'arjun',
      ),
    ).toEqual({
      status: 'none',
    });
  });
});

describe('the column order', () => {
  it('is heaviest first, equal weights in the order of the guide', () => {
    const rubric = [
      { name: 'Python service engineering', weightPercent: 15, levelNeeded: 3 },
      { name: 'Cost and reliability', weightPercent: 15, levelNeeded: 2 },
      { name: 'LLM systems in production', weightPercent: 25, levelNeeded: 4 },
      { name: 'Product judgement', weightPercent: 15, levelNeeded: 3 },
    ];
    expect(rubric.toSorted(columnOrder).map((c) => c.name)).toEqual([
      'LLM systems in production',
      'Python service engineering',
      'Cost and reliability',
      'Product judgement',
    ]);
  });
});

// AIV-P1-278: the next step for those with nothing backed, and the wording of a row with no open request.
describe('nothing backed (AIV-P1-278)', () => {
  it('lists those with nothing backed, in rank order', () => {
    const rows = [
      { ...row('youssef', { llm: 'strong' }), nothingBacked: false },
      { ...row('lukas', { llm: 'claim' }), nothingBacked: true },
      { ...row('paolo', { llm: null }), nothingBacked: true },
    ];
    expect(nothingBacked(rows).map((r) => r.personId)).toEqual(['lukas', 'paolo']);
  });

  it('leaves out those already sent a request: they are waited on, not asked again', () => {
    const rows = [
      {
        ...row('lukas', {}),
        nothingBacked: true,
        request: { status: 'sent' as const, sentAt: null, state: 'sentByEmail' as const },
      },
      {
        ...row('paolo', {}),
        nothingBacked: true,
        request: { status: 'draft' as const, sentAt: null, state: 'draft' as const },
      },
      { ...row('sneha', {}), nothingBacked: true, request: { status: 'none' as const } },
    ];
    expect(nothingBacked(rows).map((r) => r.personId)).toEqual(['paolo', 'sneha']);
  });

  it('is ready for the next step only with ten ranked and every one backed', () => {
    const ten = Array.from({ length: 10 }, (_, i) => row(`p${i}`, {}));
    expect(readyForNext(ten)).toBe(true);
    expect(readyForNext(ten.slice(1))).toBe(false);
    expect(readyForNext([...ten.slice(1), { ...row('lukas', {}), nothingBacked: true }])).toBe(false);
  });

  // SAFETY: mutation check: noRequestKey returned 'notNeeded' with needs unmet -> this test failed.
  it('reads "Not sent" until every mandatory competency meets its need, then "Not needed"', () => {
    expect(noRequestKey({ needsMet: false })).toBe('notRequested');
    expect(noRequestKey({ needsMet: true })).toBe('notNeeded');
  });
});

// Evidence redesign (Dec 2026): the table's search, order, selection scope and next action.
const named = (personId: string, name: string, request: RequestLine): EvidenceRow => ({
  ...row(personId, { llm: 'claim' }),
  name,
  request,
});
const ids = (list: readonly { personId: string }[]) => list.map((r) => r.personId);

describe('the table', () => {
  const rows = byBiggestGap(COLUMNS, [
    named('sara', 'Sara Al Qahtani', { status: 'sent', sentAt: null, state: 'sentByEmail' }),
    named('arjun', 'Arjun Menon', { status: 'none' }),
    named('priya', 'Priya Nair', { status: 'draft', sentAt: null, state: 'draft' }),
    named('hala', 'Hala Saleh', { status: 'sent', sentAt: null, state: 'notDelivered' }),
    named('noor', 'Noor Haddad', { status: 'answered', sentAt: null, state: 'answered' }),
  ]);

  it('filters by request state, searches names in any case, and sorts by name', () => {
    expect(ids(visibleRows(rows, { filter: 'notAsked', query: '', sort: 'gap' }))).toEqual(['arjun', 'priya']);
    expect(ids(visibleRows(rows, { filter: 'all', query: '  ARJ ', sort: 'gap' }))).toEqual(['arjun']);
    expect(ids(visibleRows(rows, { filter: 'all', query: '', sort: 'name' }))).toEqual([
      'arjun',
      'hala',
      'noor',
      'priya',
      'sara',
    ]);
  });

  // SAFETY: mutation check: `selectable` without the requestGroup check -> this test failed (sara, hala, noor selectable)
  it('lets only candidates not yet asked, with something to ask, be ticked', () => {
    expect(ids(rows.filter((r) => selectable(COLUMNS, r)))).toEqual(['arjun', 'priya']);
    const full = {
      ...named('omar', 'Omar', { status: 'none' }),
      cells: { llm: 'strong', retrieval: 'strong', arabic: 'strong' },
    } as const;
    expect(selectable(COLUMNS, full)).toBe(false);
  });

  it('names each row’s next step from its request', () => {
    expect(rows.map((r) => nextAction(COLUMNS, r))).toEqual([
      'viewStatus',
      'request',
      'viewDraft',
      'checkEmail',
      'reviewReply',
    ]);
  });

  it('the header checkbox ticks the whole scope, then clears it, leaving other ticks alone', () => {
    expect(toggleScope(['x'], ['a', 'b'])).toEqual(['x', 'a', 'b']);
    expect(toggleScope(['x', 'a'], ['a', 'b'])).toEqual(['x', 'a', 'b']);
    expect(toggleScope(['x', 'a', 'b'], ['a', 'b'])).toEqual(['x']);
    expect(toggleScope(['x'], [])).toEqual(['x']);
  });
});

// AIV-P1-553: the master-detail panel's rules.
describe('the candidate panel', () => {
  // SAFETY: mutation check: `triSplit` reading backed from `covers` (a claim counted as backed) -> this test failed
  it('splits CV coverage three ways adding to 100, a claim being "CV only" and zero in backed', () => {
    const claims = byBiggestGap(COLUMNS, [row('lukas', { llm: 'claim', retrieval: 'claim', arabic: null })])[0];
    expect(claims && triSplit(claims)).toEqual({ backed: 0, cvOnly: 80, unmentioned: 20 });
    const mixed = byBiggestGap(COLUMNS, [row('sara', { llm: 'strong', retrieval: 'claim', arabic: null })])[0];
    const split = mixed && triSplit(mixed);
    expect(split).toEqual({ backed: 50, cvOnly: 30, unmentioned: 20 });
    expect(split && split.backed + split.cvOnly + split.unmentioned).toBe(100);
  });

  it('lists skills to follow up first by weight times gap (a missing skill outweighs a claim), then those backed', () => {
    const columns: EvidenceColumn[] = [
      { competencyId: 'a', name: 'A', needed: 1, weightPercent: 40 },
      { competencyId: 'b', name: 'B', needed: 1, weightPercent: 30 },
      { competencyId: 'c', name: 'C', needed: 1, weightPercent: 20 },
      { competencyId: 'd', name: 'D', needed: 1, weightPercent: 10 },
    ];
    const groups = skillGroups(columns, { cells: { a: 'claim', b: null, c: 'strong', d: 'claim' } });
    expect(groups.followUp.map((c) => c.competencyId)).toEqual(['b', 'a', 'd']);
    expect(groups.backed.map((c) => c.competencyId)).toEqual(['c']);
  });

  it('counts unsent drafts apart from the not asked', () => {
    const scored = byBiggestGap(COLUMNS, [
      named('arjun', 'Arjun Menon', { status: 'none' }),
      named('priya', 'Priya Nair', { status: 'draft', sentAt: null, state: 'draft' }),
    ]);
    expect(evidenceStats(scored)).toMatchObject({ notAsked: 2, drafts: 1 });
  });
});
