import type { CompetencyResult } from '@credalent/assessment';
import type { EvidenceItemView, RequestAnswers } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { answerRows } from './answers.ts';

// AIV-P1-276: Lukas Schmidt's answers to the request (synthetic cast, personas.md).
const SENT = new Date('2026-12-06T08:00:00.000Z');
const AT = new Date('2026-12-06T10:00:00.000Z');
const names = new Map([
  ['e2e', 'End-to-end testing'],
  ['api', 'API testing'],
  ['strategy', 'Test strategy'],
]);
const answers: RequestAnswers = {
  requestId: 'r1',
  sentAt: SENT,
  answered: true,
  rows: [
    { competencyId: 'strategy', answer: 'cannot_share', fileId: null, link: null, answeredAt: AT, sourceIds: [] },
    { competencyId: 'api', answer: 'file', fileId: 'f-api', link: null, answeredAt: AT, sourceIds: ['s-api'] },
    { competencyId: 'e2e', answer: 'file', fileId: 'f-e2e', link: null, answeredAt: AT, sourceIds: ['s-e2e'] },
  ],
};
const item = (id: string, sourceId: string, openContradiction = false) =>
  ({ id, source: { id: sourceId }, openContradiction }) as unknown as EvidenceItemView;
const result = (competencyId: string, claimItemIds: string[]) =>
  ({ competencyId, proven: { level: 0, itemIds: [] }, claimItemIds }) as unknown as CompetencyResult;
const files = new Map([
  ['f-e2e', 'e2e-approach.docx'],
  ['f-api', 'api-tests.docx'],
]);

describe('answerRows', () => {
  it('Scenario: The answers block lists every answer with its status, in the scoring guide order', () => {
    const view = answerRows(
      answers,
      names,
      [result('e2e', ['i-e2e'])],
      [item('i-e2e', 's-e2e'), item('i-api', 's-api')],
      files,
    );
    expect(view).toEqual({
      sentAt: SENT,
      answered: true,
      rows: [
        {
          competencyId: 'e2e',
          name: 'End-to-end testing',
          linkItem: false,
          answer: 'file',
          fileName: 'e2e-approach.docx',
          href: '/api/files/f-e2e/link',
          answeredAt: AT,
          status: 'claim',
          next: 'source',
        },
        // Read, but cited by no competency: not inspected yet.
        {
          competencyId: 'api',
          name: 'API testing',
          linkItem: false,
          answer: 'file',
          fileName: 'api-tests.docx',
          href: '/api/files/f-api/link',
          answeredAt: AT,
          status: 'not_inspected',
        },
        {
          competencyId: 'strategy',
          name: 'Test strategy',
          linkItem: false,
          answer: 'cannot_share',
          fileName: null,
          href: null,
          answeredAt: AT,
          status: null,
        },
      ],
    });
  });

  // AIV-P1-777: cited only as a claim is not "used": it counts zero until a second source confirms it.
  // SAFETY: mutation check: counted claimItemIds as backing -> this test failed
  it('an answer that backs a score reads used; one cited only as a claim reads as a claim', () => {
    const backing = {
      competencyId: 'e2e',
      proven: { level: 3, itemIds: ['i-e2e'] },
      claimItemIds: [],
    } as unknown as CompetencyResult;
    const made = [item('i-e2e', 's-e2e'), item('i-api', 's-api')];
    const view = answerRows(answers, names, [backing, result('api', ['i-api'])], made, files);
    expect(view.rows.map((r) => r.status)).toEqual(['used', 'claim', null]);
  });

  // SAFETY: mutation check: joined every competency's results for a normal row -> this test failed
  it('reads only its own competency’s result, and a link item reads any', () => {
    const elsewhere = [
      { competencyId: 'api', proven: { level: 0, itemIds: [] }, claimItemIds: ['i-e2e'] },
      { competencyId: 'e2e', proven: { level: 3, itemIds: ['i-other'] }, claimItemIds: [] },
      { competencyId: 'strategy', proven: { level: 3, itemIds: ['i-e2e'] }, claimItemIds: [] },
    ] as unknown as CompetencyResult[];
    const row = (over: Partial<RequestAnswers['rows'][number]>) =>
      answerRows(
        { ...answers, rows: [{ ...(answers.rows[2] as RequestAnswers['rows'][number]), ...over }] },
        names,
        elsewhere,
        [item('i-e2e', 's-e2e')],
        files,
      ).rows[0];
    expect(row({})?.status).toBe('not_inspected');
    expect(row({ competencyId: 'api' })?.status).toBe('claim');
    expect(row({ competencyId: 's-cv', linkItem: true })?.status).toBe('used');
  });

  // SAFETY: mutation check: gave every claim the "ask a source" step -> this test failed
  it('names the next step by what it rests on: a note, an issuer’s confirmation, or a source', () => {
    const note = {
      id: 'i-note',
      source: { id: 's-note', kind: 'portal_submission', url: null, blobFileId: null },
    } as unknown as EvidenceItemView;
    const next = (over: Partial<RequestAnswers['rows'][number]>, items = [note]) =>
      answerRows(
        {
          ...answers,
          rows: [{ ...(answers.rows[1] as RequestAnswers['rows'][number]), sourceIds: ['s-note'], ...over }],
        },
        names,
        [result('api', ['i-note', 'i-api'])],
        items,
        files,
      ).rows[0]?.next;
    expect(next({ answer: 'note', fileId: null })).toBe('work');
    expect(next({ answer: 'cannot_share', fileId: null })).toBe('work');
    expect(next({ sourceIds: ['s-api', 's-note'] }, [note, item('i-api', 's-api')])).toBe('source');
    const credential = { sourceId: 's-api', issuer: 'x', name: 'y', awardedOn: null, confirmed: true };
    expect(next({ sourceIds: ['s-api'], credential }, [item('i-api', 's-api')])).toBe('issued');
  });

  it('an answer in a contradiction nobody resolved reads "Contradicts the CV: check", cited or not', () => {
    const view = answerRows(answers, names, [result('e2e', ['i-e2e'])], [item('i-e2e', 's-e2e', true)], files);
    expect(view.rows[0]?.status).toBe('contradicts');
    expect(answerRows(answers, names, [], [item('i-e2e', 's-e2e', true)], files).rows[0]?.status).toBe('contradicts');
  });

  // AIV-P1-286 on main: a note is an answer. SAFETY: mutation check: left 'note' out of the statuses -> this test failed
  it('a note she wrote is an answer with its status, and nothing opens it', () => {
    const noted = {
      ...answers,
      rows: [
        {
          competencyId: 'api',
          answer: 'note' as const,
          fileId: null,
          link: null,
          answeredAt: AT,
          sourceIds: ['s-api'],
        },
      ],
    };
    const [row] = answerRows(noted, names, [result('api', ['i-api'])], [item('i-api', 's-api')], files).rows;
    expect(row).toMatchObject({ answer: 'note', status: 'claim', href: null });
  });

  // SAFETY: mutation check: dropped `r.sourceIds.length > 0` from the status rule -> this test failed (no status)
  it('"I cannot share this" beside a note that became evidence still shows what the note became', () => {
    const both = {
      ...answers,
      rows: [
        {
          competencyId: 'api',
          answer: 'cannot_share' as const,
          fileId: null,
          link: null,
          answeredAt: AT,
          sourceIds: ['s-api'],
        },
      ],
    };
    const [row] = answerRows(both, names, [], [item('i-api', 's-api', true)], files).rows;
    expect(row).toMatchObject({ answer: 'cannot_share', status: 'contradicts' });
  });

  it('a scoring guide approved since her answer names none of it: still answered, never "Waiting"', () => {
    expect(answerRows(answers, new Map([['other', 'Other']]), [], [], files)).toEqual({
      sentAt: SENT,
      answered: true,
      rows: [],
    });
  });

  it('a hiring owner gets no file id, so no name and no way to the file', () => {
    const hidden = { ...answers, rows: answers.rows.map((r) => ({ ...r, fileId: null, link: null })) };
    const view = answerRows(hidden, names, [], [], new Map());
    expect(view.rows.map((r) => [r.fileName, r.href])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it('sent and unanswered is waiting; a competency the approved guide does not name is left out', () => {
    const waiting = {
      ...answers,
      answered: false,
      rows: [
        { competencyId: 'e2e', answer: null, fileId: null, link: null, answeredAt: null, sourceIds: [] },
        { competencyId: 'old', answer: null, fileId: null, link: null, answeredAt: null, sourceIds: [] },
      ],
    };
    const view = answerRows(waiting, names, [], [], new Map());
    expect(view).toMatchObject({ answered: false, rows: [{ competencyId: 'e2e', status: null }] });
  });

  // AIV-P1-500: the answer to a CV link names no competency, so it has no place in the guide's order: it follows it.
  it('lists the answer to a link item after the competencies, named by no competency', () => {
    const view = answerRows(
      {
        ...answers,
        rows: [
          {
            competencyId: 's-cv',
            linkItem: true,
            answer: 'link',
            fileId: null,
            link: 'https://work.credalent.example/a',
            answeredAt: AT,
            sourceIds: [],
          },
          ...answers.rows,
        ],
      },
      names,
      [],
      [],
      files,
    );
    expect(view.rows.map((r) => [r.competencyId, r.linkItem])).toEqual([
      ...view.rows.slice(0, -1).map((r) => [r.competencyId, false]),
      ['s-cv', true],
    ]);
    expect(view.rows.at(-1)).toMatchObject({
      answer: 'link',
      status: 'not_inspected',
      href: 'https://work.credalent.example/a',
    });
  });
});
