import { describe, expect, it } from 'vitest';
import {
  columnOrder,
  draftReady,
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
    asked('proved', { llm: 'strong', retrieval: 'strong', arabic: 'strong' }, { status: 'answered', sentAt: null }),
    asked('claims', { llm: 'claim', retrieval: 'claim', arabic: 'claim' }, { status: 'none' }),
    asked('mixed', { llm: 'claim', retrieval: 'strong' }, { status: 'quiet', sentAt: null }),
    asked('claims2', { llm: 'claim', retrieval: 'claim', arabic: 'claim' }, { status: 'draft', sentAt: null }),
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
      waiting: 1,
      undelivered: 0,
      replied: 1,
    });
    expect(evidenceStats([])).toMatchObject({ covers: null, backed: null, notAsked: 0 });
  });
});

const line = (id: string) => requestLine(REQUESTS, id, new Set(['q2']));
const REQUESTS = [
  {
    id: 'q1',
    candidateId: 'omar',
    status: 'sent' as const,
    sentAt: new Date('2026-11-10T06:00:00.000Z'),
    followUpsSent: 0,
  },
  {
    id: 'q2',
    candidateId: 'priya',
    status: 'sent' as const,
    sentAt: new Date('2026-11-10T06:00:00.000Z'),
    followUpsSent: 0,
  },
];
describe('a request whose email did not arrive (AIV-P1-497)', () => {
  const sent = new Date('2026-11-10T06:00:00.000Z');
  it('is counted as "not delivered", apart from "waiting"', () => {
    expect(line('priya')).toEqual({ status: 'sent', sentAt: sent.toISOString(), undelivered: true });
    expect(line('omar')).toEqual({ status: 'sent', sentAt: sent.toISOString() });
    const rows = ['omar', 'priya'].map((id) => ({ ...row(id, {}), request: line(id) }));
    expect(evidenceStats(byBiggestGap(COLUMNS, rows))).toMatchObject({ waiting: 1, undelivered: 1 });
    expect(rows.map(requestGroup)).toEqual(['waiting', 'undelivered']);
  });
});

describe('the request line', () => {
  const sent = new Date('2026-11-10T06:00:00.000Z');
  it('says where the open request stands, with its send time, and "none" with none open', () => {
    const requests = [
      { id: 'q1', candidateId: 'omar', status: 'quiet' as const, sentAt: sent, followUpsSent: 2 },
      { id: 'q2', candidateId: 'priya', status: 'draft' as const, sentAt: null, followUpsSent: 0 },
    ];
    expect(requestLine(requests, 'omar')).toEqual({ status: 'quiet', sentAt: sent.toISOString() });
    expect(requestLine(requests, 'priya')).toEqual({ status: 'draft', sentAt: null });
    expect(requestLine(requests, 'arjun')).toEqual({ status: 'none' });
    expect(
      requestLine([{ id: 'q3', candidateId: 'arjun', status: 'closed', sentAt: sent, followUpsSent: 0 }], 'arjun'),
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

const withRequest = (personId: string, request?: EvidenceRow['request']): EvidenceRow => ({
  personId,
  name: personId,
  cells: {},
  nothingBacked: false,
  needsMet: false,
  ...(request && { request }),
});

describe('"Request evidence from N" (AIV-P1-107)', () => {
  it('counts only "Draft ready" requests, in rank order', () => {
    const rows = [
      withRequest('priya', { status: 'draft', sentAt: null }),
      withRequest('sara', { status: 'sent', sentAt: '2026-11-18T06:00:00.000Z' }),
      withRequest('omar', { status: 'draft', sentAt: null }),
      withRequest('arjun', { status: 'none' }),
      withRequest('huda'),
      withRequest('maria', { status: 'draft', sentAt: null }),
    ];
    expect(draftReady(rows).map((r) => r.personId)).toEqual(['priya', 'omar', 'maria']);
    expect(draftReady([withRequest('arjun', { status: 'none' })])).toEqual([]);
  });
  it('takes at most 10 at a time, the highest ranked first', () => {
    const rows = Array.from({ length: 12 }, (_, i) => withRequest(`p${i}`, { status: 'draft', sentAt: null }));
    expect(draftReady(rows).map((r) => r.personId)).toEqual(rows.slice(0, 10).map((r) => r.personId));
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
      { ...row('lukas', {}), nothingBacked: true, request: { status: 'sent' as const, sentAt: null } },
      { ...row('paolo', {}), nothingBacked: true, request: { status: 'draft' as const, sentAt: null } },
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
    named('sara', 'Sara Al Qahtani', { status: 'sent', sentAt: null }),
    named('arjun', 'Arjun Menon', { status: 'none' }),
    named('priya', 'Priya Nair', { status: 'draft', sentAt: null }),
    named('hala', 'Hala Saleh', { status: 'sent', sentAt: null, undelivered: true }),
    named('noor', 'Noor Haddad', { status: 'answered', sentAt: null }),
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
      'request',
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
