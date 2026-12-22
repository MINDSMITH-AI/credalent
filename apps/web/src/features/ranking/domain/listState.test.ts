import { describe, expect, it } from 'vitest';
import { DEFAULT_SORT, listParams, parseListState, parseSort, sortRows } from './listState.ts';
import { NO_FILTERS, type CandidateRow } from './ranking.ts';

// AIV-P1-496. Synthetic cast only (docs/00-product/personas.md).
const row = (
  id: string,
  name: string | null,
  stage: CandidateRow['stage'],
  upTo: number | null,
  rank = 1,
): CandidateRow => ({
  id,
  personId: `p-${id}`,
  name,
  stage,
  score:
    upTo === null
      ? null
      : ({ backedScore: 10, upperBound: upTo, rank } as unknown as NonNullable<CandidateRow['score']>),
});
// In rank order, as the page hands them over.
const rows = [
  row('1', 'Sara Al Qahtani', 'new', 84, 1),
  row('2', 'Arjun Menon', 'interview', 76, 2),
  row('4', 'Daniel Novak', 'interview', 90, 3),
  row('3', 'Huda Rahman', 'new', null),
];
const ids = (sorted: CandidateRow[]) => sorted.map((r) => r.id);
const choices = { stages: ['new', 'interview'], missing: ['Arabic NLP'] };

describe('the address holds the filters and the sort', () => {
  it('reads stage, missing, suggestion and sort; the query is passed in, never read from the address', () => {
    const params = new URLSearchParams('stage=interview&missing=Arabic+NLP&suggestion=maybe&sort=-upTo&q=Sara');
    const { filters, sort } = parseListState(params, choices, 'kept in memory');
    expect(filters).toEqual({
      query: 'kept in memory',
      stage: 'interview',
      missing: 'Arabic NLP',
      suggestion: 'maybe',
    });
    expect(sort).toEqual({ column: 'upTo', direction: 'descending' });
  });

  it('drops a value the page does not offer, and anything else is the default', () => {
    const { filters, sort } = parseListState(
      new URLSearchParams('stage=hired&missing=Nope&suggestion=reject&sort=salary'),
      choices,
    );
    expect(filters).toEqual(NO_FILTERS);
    expect(sort).toEqual(DEFAULT_SORT);
  });

  it('writes only what is set, and the default sort not at all; the query is never written', () => {
    expect(listParams({ ...NO_FILTERS, query: 'Sara' }, DEFAULT_SORT)).toEqual({
      stage: null,
      missing: null,
      suggestion: null,
      sort: null,
    });
    const set = listParams(
      { query: 'Sara', stage: 'new', missing: 'Arabic NLP', suggestion: 'maybe' },
      { column: 'candidate', direction: 'ascending' },
    );
    expect(set).toEqual({ stage: 'new', missing: 'Arabic NLP', suggestion: 'maybe', sort: 'candidate' });
    // SAFETY: mutation check: add `q: filters.query` to listParams -> this test failed (a name in the address, AGENTS.md 1.2)
    expect(Object.keys(set)).not.toContain('q');
    expect(JSON.stringify(set)).not.toContain('Sara');
  });

  it('round-trips a sort', () => {
    for (const sort of [
      { column: 'stage', direction: 'ascending' },
      { column: 'upTo', direction: 'descending' },
    ] as const)
      expect(parseSort(listParams(NO_FILTERS, sort).sort)).toEqual(sort);
  });
});

describe('sorting the rows', () => {
  it('Score descending is the rank order, ascending its reverse with the unscored still last', () => {
    expect(ids(sortRows(rows, DEFAULT_SORT))).toEqual(['1', '2', '4', '3']);
    expect(ids(sortRows(rows, { column: 'score', direction: 'ascending' }))).toEqual(['4', '2', '1', '3']);
  });

  it('keeps a row with no figure last in both directions, and sorts an unread name by its file name', () => {
    const scored = [
      row('1', 'Sara Al Qahtani', 'new', 84, 1),
      row('2', 'Arjun Menon', 'new', 76, 2),
      row('3', 'Huda Rahman', 'new', null),
    ];
    expect(ids(sortRows(scored, { column: 'score', direction: 'ascending' }))).toEqual(['2', '1', '3']);
    const unread = { ...row('4', null, 'new', 50, 3), fileName: 'cv-b.pdf' };
    const unnamed = row('5', null, 'new', 50, 4);
    expect(ids(sortRows([unnamed, unread, ...scored], { column: 'candidate', direction: 'ascending' }))).toEqual([
      '2',
      '4',
      '3',
      '1',
      '5',
    ]);
    expect(ids(sortRows([unnamed, unread, ...scored], { column: 'candidate', direction: 'descending' })).at(-1)).toBe(
      '5',
    );
  });

  it('"Up to" orders by the ceiling, and a row with none is last in either direction', () => {
    expect(ids(sortRows(rows, { column: 'upTo', direction: 'descending' }))).toEqual(['4', '1', '2', '3']);
    expect(ids(sortRows(rows, { column: 'upTo', direction: 'ascending' }))).toEqual(['2', '1', '4', '3']);
  });

  it('Name is alphabetical and Stage follows the pipeline, ties keeping their rank order', () => {
    expect(ids(sortRows(rows, { column: 'candidate', direction: 'ascending' }))).toEqual(['2', '4', '3', '1']);
    expect(ids(sortRows(rows, { column: 'stage', direction: 'ascending' }))).toEqual(['1', '3', '2', '4']);
  });
});

it('skill sorting is explicit, keeps missing scores last and leaves ranks intact', () => {
  const first = row('a', 'Sara', 'interview', 50, 1);
  const next = row('b', 'Daniel', 'interview', 40, 2);
  if (!next.score) throw new Error('Missing test score');
  next.score.skillFit = { backed: 60, upTo: 80, covered: 1, total: 2 };
  expect(ids(sortRows([first, next], parseSort('-skillFit')))).toEqual(['b', 'a']);
  expect(ids(sortRows([first, next], DEFAULT_SORT))).toEqual(['a', 'b']);
});
