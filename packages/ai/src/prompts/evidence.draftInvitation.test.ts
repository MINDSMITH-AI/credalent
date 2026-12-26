import { describe, expect, it } from 'vitest';
import { loadGolden } from '../../evals/golden.ts';
import { checkOutput, InvalidCitation, SchemaMismatch, UncitedOutput } from '../citations.ts';
import { CONTACT_EXTRACTION_TASKS, redactSources } from '../identifiers.ts';
import { DRAFT_INVITATION_SYSTEM, draftInvitationRequest } from './evidence.draftInvitation.ts';

// Feature: Draft an invitation from cited work (AIV-P2-157). Synthetic cast only.
const items = [
  { id: 'item-harness', kind: 'document' as const, text: 'Test harness for the checkout. Wrote it with Omar.' },
  { id: 'item-repo', kind: 'repo' as const, text: 'repository release-checks\nauthored 88 of 97 commits' },
];
const cases = loadGolden(`${import.meta.dirname}/../../evals`).get('evidence.draftInvitation') ?? [];
const work = (phrase: string, sourceId = 'S1', quote = 'Test harness for the checkout') => ({
  phrase,
  citations: [{ sourceId, quote }],
});
const check = (...works: object[]) =>
  checkOutput('evidence.draftInvitation', JSON.stringify({ works }), draftInvitationRequest(items).schema, items);

describe('evidence.draftInvitation (AIV-P2-157)', () => {
  it('Scenario: A cited draft: each work is mapped back to the evidence item it cites', () => {
    const { works } = check(
      work('the test harness for the checkout'),
      work('the release-checks repository', 'S2', 'repository release-checks'),
    );
    expect(works.map((w) => [w.phrase, w.citations.map((c) => c.sourceId)])).toEqual([
      ['the test harness for the checkout', ['item-harness']],
      ['the release-checks repository', ['item-repo']],
    ]);
    expect(check().works).toEqual([]);
  });

  // SAFETY: mutation check: removed the not_in_source refusal -> the invented, other source and praise rows failed
  // SAFETY: mutation check: let any cited source hold each word -> the two sources row failed
  // SAFETY: mutation check: removed the names_person refusal -> the named person row failed
  it.each([
    ['work its source does not hold, beside a real quote', work('the payments fraud model'), 'not_in_source'],
    ['work only another source holds', work('the release-checks repository'), 'not_in_source'],
    [
      'work put together from two real sources',
      {
        phrase: 'the checkout commits',
        citations: [
          { sourceId: 'S1', quote: 'Test harness for the checkout' },
          { sourceId: 'S2', quote: 'authored 88 of 97 commits' },
        ],
      },
      'not_in_source',
    ],
    ['praise', work('the excellent test harness'), 'not_in_source'],
    ['a person a source names', work('the test harness with Omar'), 'names_person'],
    ['a placeholder', work('the test harness [CANDIDATE] wrote'), 'placeholder'],
    ['a sentence', work('Omar wrote the test harness'), 'not_a_thing'],
    ['a long phrase', work(`the ${'test '.repeat(12)}harness`), 'too_long'],
  ])('Scenario: An invented fact is rejected: %s', (_, bad, rule) => {
    try {
      check(work('the test harness'), bad);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SchemaMismatch);
      expect((error as SchemaMismatch).rules).toContain(`works.1.phrase:${rule}`);
    }
  });

  it('Scenario: An invented fact is rejected: a source or a quote that does not exist, or no citation', () => {
    expect(() => check(work('the harness', 'S1', 'a harness for payroll'))).toThrow(InvalidCitation);
    expect(() => check({ phrase: 'the test harness', citations: [] })).toThrow(UncitedOutput);
    expect(() => check(work('the test harness', 'S9', 'x'))).toThrow(InvalidCitation);
  });

  it('puts nothing of the person in the prompt: their work goes only as redacted sources', () => {
    const request = draftInvitationRequest(items);
    expect(`${request.system}\n${request.prompt}`).not.toMatch(/harness for the checkout|release-checks/);
    expect(DRAFT_INVITATION_SYSTEM).not.toMatch(/Hala|QA Automation/);
    const named = [
      { ...items[0], id: 'i', kind: 'document' as const, text: 'Test harness by Hala Saleh, hala.saleh@example.com' },
    ];
    const { sources } = redactSources(
      draftInvitationRequest(named).sources,
      { names: ['Hala Saleh'], emails: ['hala.saleh@example.com'], phones: [] },
      CONTACT_EXTRACTION_TASKS.includes('evidence.draftInvitation'),
    );
    expect(sources[0]?.text).not.toMatch(/Hala|Saleh|@/);
  });

  // The recorded answers are written by hand, so each must be one the product would accept.
  it('every golden answer passes the product schema', () => {
    expect(cases).toHaveLength(8);
    for (const c of cases)
      expect(draftInvitationRequest(c.sources).schema.safeParse(c.recorded.output).error, c.id).toBeUndefined();
  });
});
