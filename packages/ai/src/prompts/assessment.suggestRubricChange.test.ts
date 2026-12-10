import { describe, expect, it } from 'vitest';
import { checkOutput, InvalidCitation, SchemaMismatch } from '../citations.ts';
import { suggestRubricChangeRequest } from './assessment.suggestRubricChange.ts';

// Feature: Suggest a rubric change from calibration (AIV-P2-072). Synthetic: both people rated Rana Malik (C1) higher.
const REASONS = [
  { id: 'view-layla', kind: 'document' as const, text: 'Product judgement the CV undersells.' },
  { id: 'view-hassan', kind: 'document' as const, text: 'She led the pricing launch; real product judgement.' },
];
const request = suggestRubricChangeRequest(
  {
    competencies: [
      { name: 'Python service engineering', weightPercent: 60, levelNeeded: 3 },
      { name: 'Product judgement', weightPercent: 15, levelNeeded: 3 },
      { name: 'Retrieval and evaluation', weightPercent: 25, levelNeeded: 4 },
    ],
    candidates: [
      {
        rank: 19,
        levels: [
          { proven: 1, claimed: 3 },
          { proven: 3, claimed: 4 },
          { proven: 0, claimed: 2 },
        ],
      },
    ],
    ranked: 19,
    views: [
      { candidate: 0, view: 'higher' },
      { candidate: 0, view: 'higher' },
    ],
  },
  REASONS,
);
const check = (answer: unknown) => checkOutput(request.task, JSON.stringify(answer), request.schema, request.sources);
const cite = (sourceId: string, quote: string) => ({ sourceId, quote });
const change = (weights: object[], citations = [cite('S1', 'Product judgement'), cite('S2', 'pricing launch')]) => ({
  change: { weights, citations },
});
const FIVE_TO_PRODUCT = [
  { competency: 'K2', from: 15, to: 20 },
  { competency: 'K1', from: 60, to: 55 },
];
/** The schema rules a rejected answer broke, or none when it was kept. */
const rulesOf = (weights: object[]) => {
  try {
    check(change(weights));
  } catch (error) {
    if (!(error instanceof SchemaMismatch)) throw error;
    return error.rules;
  }
  return [];
};

describe('Scenario: The model output is rejected when it does not hold', () => {
  it('keeps a change that totals 100% and cites existing reasons, with their opaque ids', () => {
    const checked = check(change(FIVE_TO_PRODUCT));
    expect(checked.change?.weights).toEqual(FIVE_TO_PRODUCT);
    expect(checked.change?.citations.map((c) => c.sourceId)).toEqual(['view-layla', 'view-hassan']);
  });

  it('keeps "no change"', () => {
    expect(check({ change: null })).toEqual({ change: null });
  });

  // SAFETY: mutation check: removed the weights_total issue from rubricChangeSchema -> this test failed (105% kept)
  it('rejects weights that would total 105%', () => {
    // 20 + 30 + 55 = 105.
    const over = [
      { competency: 'K2', from: 15, to: 20 },
      { competency: 'K3', from: 25, to: 30 },
      { competency: 'K1', from: 60, to: 55 },
    ];
    expect(rulesOf(over)).toEqual(['change.weights:weights_total']);
  });

  it('rejects a competency not in the guide, a "from" that is not its weight, and one named twice', () => {
    const fromPython = { competency: 'K1', from: 60, to: 55 };
    expect(rulesOf([{ competency: 'K9', from: 15, to: 20 }, fromPython])).toContain(
      'change.weights.0:unknown_competency',
    );
    expect(rulesOf([{ competency: 'K2', from: 10, to: 15 }, fromPython])).toContain(
      'change.weights.0:from_not_current',
    );
    expect(
      rulesOf([
        { competency: 'K2', from: 15, to: 20 },
        { competency: 'K2', from: 15, to: 10 },
      ]),
    ).toContain('change.weights.1:competency_twice');
    expect(
      rulesOf([
        { competency: 'K2', from: 15, to: 40 },
        { competency: 'K1', from: 60, to: 35 },
      ]),
    ).toEqual(['change.weights.0:move_too_large', 'change.weights.1:move_too_large']);
    // Nothing moving is no change; one weight listed as it stands beside a real move is kept.
    expect(
      rulesOf([
        { competency: 'K3', from: 25, to: 25 },
        { competency: 'K2', from: 15, to: 15 },
      ]),
    ).toEqual(['change.weights:no_change']);
    expect(rulesOf([...FIVE_TO_PRODUCT, { competency: 'K3', from: 25, to: 25 }])).toEqual([]);
  });

  // SAFETY: mutation check: removed the unknown-source throw from checkOutput -> this test failed
  it('rejects a citation of a reason that does not exist', () => {
    expect(() => check(change(FIVE_TO_PRODUCT, [cite('S3', 'Product judgement')]))).toThrow(InvalidCitation);
  });
});

describe('Scenario: Reasons reach the model without names', () => {
  it('names candidates and competencies by key in the prompt; the reasons go only as sources', () => {
    expect(request.prompt).toContain('C1, ranked #19 of 19: K1 proven 1, claimed 3; K2 proven 3, claimed 4');
    expect(request.prompt).toContain('S1: a person says C1 should rank higher.');
    for (const reason of REASONS) expect(request.prompt).not.toContain(reason.text);
  });
});
