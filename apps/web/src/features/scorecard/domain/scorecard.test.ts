import { RATINGS as APPLIED, RATING_TARGET } from '@credalent/assessment';
import { intlConfig } from '@credalent/i18n';
import { MARKS, RATINGS, type ScorecardDraft } from '@credalent/interviews';
import { describe, expect, it } from 'vitest';
import {
  effectLines,
  liveCoverage,
  previewInput,
  saveDraftInput,
  shownQuestions,
  startingDraft,
  type EffectPreview,
  codeQuestions,
} from './scorecard.ts';

// AIV-P2-004. Synthetic cast and opaque ids only.
const RETRIEVAL = '0190d4a2-0000-7000-9000-000000000040';
const COST = '0190d4a2-0000-7000-9000-000000000041';
const question = (text: string) => ({ text, strongAnswer: '', weakAnswer: '', citations: [] });
const shown = [
  { competencyId: RETRIEVAL, questions: [question('How was the 71% measured?'), question('What changed?')] },
  { competencyId: COST, questions: [] },
];

describe('the scorecard ratings', () => {
  it('are the ratings the assessment applies (AIV-P1-117), in the same order', () => {
    expect(RATINGS).toEqual(APPLIED);
  });
});

describe('startingDraft', () => {
  it('with nothing stored: every competency unrated, every question unmarked, one own-questions entry where none were suggested', () => {
    expect(startingDraft(shown, null)).toEqual({
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: null,
          note: '',
          questions: [
            { text: 'How was the 71% measured?', mark: null },
            { text: 'What changed?', mark: null },
          ],
        },
        { competencyId: COST, rating: null, note: '', questions: [{ text: '', mark: null }] },
      ],
      recommendation: null,
    });
  });

  it('keeps the stored rating, note and recommendation, and a mark only for the same question', () => {
    const stored: ScorecardDraft = {
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: 'clearly_shown',
          note: 'Walked through the 200-question set he built',
          // Suggested again since: "What changed?" is still asked, the other question is gone.
          questions: [
            { text: 'Who built the set?', mark: 'not_asked' },
            { text: 'What changed?', mark: 'not_answered' },
          ],
        },
        { competencyId: COST, rating: null, note: '', questions: [{ text: '', mark: 'not_asked' }] },
      ],
      recommendation: 'more_evidence',
    };
    const draft = startingDraft(shown, stored);
    expect(draft.competencies[0]).toMatchObject({
      rating: 'clearly_shown',
      note: 'Walked through the 200-question set he built',
      questions: [
        { text: 'How was the 71% measured?', mark: null },
        { text: 'What changed?', mark: 'not_answered' },
      ],
    });
    expect(draft.competencies[1]?.questions).toEqual([{ text: '', mark: 'not_asked' }]);
    expect(draft.recommendation).toBe('more_evidence');
  });
});

describe('saveDraftInput', () => {
  it('takes an interview id and a draft, and nothing else', () => {
    const draft = startingDraft(shown, null);
    expect(saveDraftInput.safeParse({ interviewId: RETRIEVAL, draft, interviewerUserId: RETRIEVAL }).success).toBe(
      true,
    );
    expect(saveDraftInput.safeParse({ interviewId: 'daniel', draft, interviewerUserId: RETRIEVAL }).success).toBe(
      false,
    );
    expect(
      saveDraftInput.safeParse({
        interviewId: RETRIEVAL,
        draft: { ...draft, overallScore: 4 },
        interviewerUserId: RETRIEVAL,
      }).success,
    ).toBe(false);
  });
});

// AIV-P2-005: Daniel Novak's "Retrieval and evaluation" rests on a CV claim stored as Supporting; his evidence score is 55.
// The states are the assessment's own preview (AIV-P1-117); here only how the panel reads them.
const daniel = [
  {
    competencyId: RETRIEVAL,
    name: 'Retrieval and evaluation',
    evidence: { lead: { strength: 'supporting' as const } },
  },
  { competencyId: COST, name: 'Cost and reliability', evidence: null },
];
type CompetencyState = EffectPreview['changes'][number]['from'];
const state = (strength: CompetencyState['strength'], provenLevel: CompetencyState['provenLevel'] = 0) => ({
  strength,
  provenLevel,
});
const effect = (from: CompetencyState, to: CompetencyState, score: [number, number]): EffectPreview => ({
  previewId: 'p1',
  backedScore: { from: score[0], to: score[1] },
  upperBound: { from: 70, to: 70 },
  changes: [{ competencyId: RETRIEVAL, from, to }],
});
const unchanged: EffectPreview = {
  previewId: 'p1',
  backedScore: { from: 55, to: 55 },
  upperBound: { from: 70, to: 70 },
  changes: [],
};
const line = (rating: (typeof RATINGS)[number], preview: EffectPreview) =>
  effectLines([{ competencyId: RETRIEVAL, rating }], preview, daniel);

describe('effectLines', () => {
  it.each([
    ['not_shown', effect(state('supporting'), state('claim'), [55, 55]), 'weakened', 'supporting', 'claim'],
    ['partly_shown', unchanged, 'unchanged', 'supporting', 'supporting'],
    [
      'clearly_shown',
      effect(state('supporting'), state('medium', 3), [55, 67]),
      'strengthened',
      'supporting',
      'medium',
    ],
    [
      'strongly_shown',
      effect(state('supporting'), state('medium', 3), [55, 67]),
      'strengthened',
      'supporting',
      'medium',
    ],
  ] as const)('%s reads %s from %s to %s', (rating, preview, direction, from, to) => {
    expect(line(rating, preview)).toEqual([
      { competencyId: RETRIEVAL, name: 'Retrieval and evaluation', rating, direction, from, to },
    ]);
  });

  it('a rating that moves nothing reads "No change", and a level gained at the same strength is strengthened', () => {
    expect(line('clearly_shown', effect(state('strong', 4), state('strong', 4), [70, 70]))[0]?.direction).toBe(
      'unchanged',
    );
    expect(line('clearly_shown', effect(state('medium', 2), state('medium', 3), [55, 58]))[0]?.direction).toBe(
      'strengthened',
    );
    expect(line('clearly_shown', effect(state(null), state('medium', 3), [55, 67]))[0]).toMatchObject({
      direction: 'strengthened',
      from: null,
      to: 'medium',
    });
  });

  it('lists every rating in the order sent, and a competency with no evidence stays at none', () => {
    const preview: EffectPreview = {
      previewId: 'p1',
      backedScore: { from: 55, to: 55 },
      upperBound: { from: 70, to: 70 },
      changes: [{ competencyId: RETRIEVAL, from: state('supporting'), to: state('claim') }],
    };
    expect(
      effectLines(
        [
          { competencyId: COST, rating: 'partly_shown' },
          { competencyId: RETRIEVAL, rating: 'not_shown' },
        ],
        preview,
        daniel,
      ).map((l) => [l.name, l.direction, l.from, l.to]),
    ).toEqual([
      ['Cost and reliability', 'unchanged', null, null],
      ['Retrieval and evaluation', 'weakened', 'supporting', 'claim'],
    ]);
  });
});

describe('previewInput', () => {
  it('takes an interview id and at least one rating of a competency, and nothing else', () => {
    const ratings = [{ competencyId: RETRIEVAL, rating: 'strongly_shown' }];
    expect(previewInput.safeParse({ interviewId: COST, ratings }).success).toBe(true);
    expect(previewInput.safeParse({ interviewId: COST, ratings: [] }).success).toBe(false);
    expect(previewInput.safeParse({ interviewId: COST, ratings: [{ ...ratings[0], rating: 'strong' }] }).success).toBe(
      false,
    );
    expect(previewInput.safeParse({ interviewId: COST, ratings, assessmentId: RETRIEVAL }).success).toBe(false);
  });
});

describe('shownQuestions (AIV-P2-006)', () => {
  const stored = {
    status: 'suggested',
    gaps: [{ competencyId: 'c-retrieval', questions: ['How was the 71% measured?'] }],
  };

  // SAFETY: mutation check: replaced the `onVersion &&` gate with `true &&` -> this test failed (the questions came back).
  it('shows no question unless the latest assessment is on the interview’s rubric version', () => {
    expect(shownQuestions(false, stored)).toEqual(new Map());
    expect(shownQuestions(true, stored)).toEqual(new Map([['c-retrieval', ['How was the 71% measured?']]]));
  });

  it('shows none while nothing is suggested', () => {
    expect(shownQuestions(true, { status: 'not_suggested' })).toEqual(new Map());
    expect(shownQuestions(true, null)).toEqual(new Map());
  });
});

describe('liveCoverage (AIV-P1-196)', () => {
  it('counts rated competencies and marked suggested questions, never the unnamed own-questions entry', () => {
    const draft: ScorecardDraft = {
      competencies: [
        {
          competencyId: RETRIEVAL,
          rating: 'clearly_shown',
          note: 'Walked through the set',
          questions: [
            { text: 'How was the 71% measured?', mark: null },
            { text: 'What changed?', mark: 'not_answered' },
          ],
        },
        // Every question marked: not tested, so not rated whatever its stored rating.
        { competencyId: COST, rating: 'partly_shown', note: '', questions: [{ text: '', mark: 'not_asked' }] },
      ],
      recommendation: null,
    };
    expect(liveCoverage(draft)).toEqual({ rated: 1, competencies: 2, marked: 1, questions: 2 });
  });
});

describe('Scenario: Each rating states its effect (AIV-P1-288)', () => {
  // SAFETY: mutation check: set RATING_TARGET.partly_shown to 'medium' in the assessment -> this test failed
  // AIV-P1-473: Not shown counts zero in "up to" too, and is the interviewer's finding.
  it('each line says what the assessment applies: zero in both scores, nothing above the evidence, or Medium evidence', async () => {
    const lines: Record<string, string> = (await intlConfig('en', 'UTC')).messages.scorecard.ratingEffects;
    const says = {
      claim: 'no longer counts, neither as backed by evidence nor towards “up to”',
      medium: 'Medium interview evidence',
    } as const;
    for (const rating of RATINGS) {
      const target = RATING_TARGET[rating];
      expect(lines[rating], rating).toContain(target === null ? 'does not raise the backed level' : says[target]);
    }
    expect(lines.partly_shown).toBe(
      'recorded on the scorecard. It adds no evidence and does not raise the backed level.',
    );
  });

  // The scale is defined once at the top (AIV-P1-387): two options never say the same thing, and a mark says what it adds.
  it('no two ratings read the same, and the marks that test nothing say they leave a gap to close', async () => {
    const { ratingEffects, markEffects } = (await intlConfig('en', 'UTC')).messages.scorecard;
    expect(new Set(RATINGS.map((r) => ratingEffects[r])).size).toBe(RATINGS.length);
    expect(markEffects.not_asked).toBe('Adds nothing and leaves a gap to close.');
    expect(markEffects.not_answered).toBe(markEffects.not_asked);
    expect(Object.keys(markEffects)).toEqual([...MARKS]);
  });
});

const guideWith = (status: 'ready' | 'preparing') => ({ status }) as Parameters<typeof codeQuestions>[0];

// AIV-P1-191: a ready guide replaces the suggested questions, but not the ones about the candidate's own code.
describe('codeQuestions', () => {
  const cited = { text: 'Why a fixed sleep?', code: [{}] };
  const suggested = new Map<string, { text: string; code?: unknown[] }[]>([
    ['c1', [{ text: 'How was it measured?' }, cited, { text: 'What changed?', code: [] }]],
    ['c2', [{ text: 'Who built it?' }]],
  ]);
  it('gives the code-cited ones beside a ready guide, in their order', () => {
    expect(codeQuestions(guideWith('ready'), suggested)).toEqual(
      new Map([
        ['c1', [cited]],
        ['c2', []],
      ]),
    );
  });

  it('gives none without a ready guide, where the suggested set is the page’s own questions', () => {
    expect(codeQuestions(null, suggested).size).toBe(0);
    expect(codeQuestions(guideWith('preparing'), suggested).size).toBe(0);
  });
});
