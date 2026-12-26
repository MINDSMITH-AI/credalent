import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  assessedRatings,
  MARKS,
  notAssessed,
  nothingAssessed,
  noteExcerpt,
  rebuildDraft,
  scorecardCompetencyIds,
  scorecardDraftSchema,
  toInterviewNoteEvidence,
  unexplained,
  type DraftCompetency,
  type ScorecardDraft,
} from './scorecard.ts';
import type { LiveTaskAttempt } from './liveTask.ts';

// AIV-P2-004: Daniel Novak's Round 1 scorecard (synthetic cast, opaque ids).
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const RETRIEVAL = id(40);
const COST = id(41);
const INTERVIEW = id(60);
const AYESHA = id(1);
const NOTE = 'Walked through the 200-question set he built';

const competency = (over: Partial<DraftCompetency>): DraftCompetency => ({
  competencyId: COST,
  rating: null,
  note: '',
  questions: [
    { text: 'In the March incident, what did you do in the first thirty minutes?', mark: null },
    { text: 'What would you watch to catch it earlier next time?', mark: null },
  ],
  ...over,
});
const allMarked = (mark: (typeof MARKS)[number], over: Partial<DraftCompetency> = {}) =>
  competency({ ...over, questions: competency({}).questions.map((q) => ({ ...q, mark })) });
const rated = competency({ competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE });
const draft = (...competencies: DraftCompetency[]): ScorecardDraft => ({ competencies, recommendation: null });
const scorecard = (...competencies: DraftCompetency[]) => ({
  interviewId: INTERVIEW,
  authorMemberId: AYESHA,
  draft: draft(...competencies),
});

describe('Scenario Outline: A competency that was not tested stays a gap', () => {
  // SAFETY: mutation check: made assessedRatings give an all-marked competency the rating 'not_shown' -> these tests failed (a "Not shown" change for Cost and reliability)
  it.each(['not_asked', 'not_answered'] as const)(
    'every question marked %s: not assessed, no strength change and no evidence payload',
    (mark) => {
      // Even a rating given before the questions were marked carries nothing.
      for (const cost of [allMarked(mark), allMarked(mark, { rating: 'not_shown', note: 'Could not say' })]) {
        expect(notAssessed(cost)).toBe(true);
        expect(assessedRatings(draft(rated, cost)).map((r) => r.competencyId)).toEqual([RETRIEVAL]);
        expect(toInterviewNoteEvidence(scorecard(rated, cost)).map((p) => p.competencyId)).toEqual([RETRIEVAL]);
        expect(nothingAssessed(draft(cost))).toBe(false);
      }
    },
  );

  // SAFETY: mutation check: made notAssessed count any mark -> this test failed (an answered competency read as a gap)
  it('every question answered is a positive state: the competency is still assessed', () => {
    const answered = allMarked('answered', { rating: 'clearly_shown', note: NOTE });
    expect(notAssessed(answered)).toBe(false);
    expect(assessedRatings(draft(answered)).map((r) => r.competencyId)).toEqual([COST]);
  });

  it('one question still open, or no question at all, is not "not assessed"', () => {
    const questions = competency({}).questions.map((q, i) => ({ ...q, mark: i === 0 ? ('not_asked' as const) : null }));
    expect(notAssessed({ questions })).toBe(false);
    expect(notAssessed({ questions: [] })).toBe(false);
  });
});

const at = (m: number, s = 0) => new Date(Date.UTC(2026, 11, 8, 10, m, s));
const attempt = (over: Partial<LiveTaskAttempt>): LiveTaskAttempt => ({
  id: id(70),
  workspaceId: id(2),
  interviewId: INTERVIEW,
  jobId: id(3),
  competencyId: RETRIEVAL,
  title: 'Fix the decline mix',
  scenario: 'Synthetic scenario.',
  aiPolicy: 'allowed_with_disclosure',
  minutes: 10,
  tokenHash: 'a'.repeat(64),
  status: 'submitted',
  revealedAt: at(0),
  openedAt: at(1),
  submittedAt: at(9, 40),
  closesAt: at(120),
  extraMinutes: 0,
  timeRequestedAt: null,
  answer: 'select decline_code, count(*) from auths group by 1',
  answerFormat: 'code',
  disclosure: 'Asked an assistant for the SQL syntax.',
  sentToPage: false,
  options: null,
  code: null,
  ...over,
});
describe('Scenario: The extra time a candidate agreed to is not in the evidence text (AIV-P2-102)', () => {
  // SAFETY: mutation check: wrote the extra minutes back into noteExcerpt -> this test failed
  it('names no extra time, however much was given', () => {
    const [payload] = toInterviewNoteEvidence({
      ...scorecard(competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: NOTE })),
      attempts: [attempt({ extraMinutes: 5 })],
    });
    expect(payload?.liveTask?.extraMinutes).toBe(5);
    expect(noteExcerpt({ note: NOTE, liveTask: payload?.liveTask })).not.toMatch(/extra time|minutes of extra/i);
  });
});

describe('Scenario: A multiple-choice warm-up is never evidence (AIV-P2-102)', () => {
  // SAFETY: mutation check: dropped the `!isWarmUp(a)` filter in toInterviewNoteEvidence -> this test failed
  it('skips a warm-up answer, and keeps the written task beside it', () => {
    const warmUp = attempt({
      id: id(74),
      revealedAt: at(40),
      openedAt: at(41),
      submittedAt: at(42),
      options: ['a', 'b'],
      answer: 'a',
    });
    const written = attempt({});
    const [skipped] = toInterviewNoteEvidence({
      ...scorecard(competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: NOTE })),
      attempts: [warmUp],
    });
    expect(skipped).not.toHaveProperty('liveTask');
    const [kept] = toInterviewNoteEvidence({
      ...scorecard(competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: NOTE })),
      attempts: [warmUp, written],
    });
    expect(kept).toHaveProperty('liveTask.title', 'Fix the decline mix');
  });
});
describe('Scenario: The explanation is linked to the exact code (AIV-P2-103)', () => {
  it('the payload cites the evidence item, the lines and the attempt; its text names the lines, never the code', () => {
    const code = { itemId: id(80), path: 'eval/grader.py', startLine: 40, endLine: 92, excerpt: 'synthetic-code' };
    const explained = attempt({ code, answer: '', aiPolicy: 'not_allowed', disclosure: '' });
    const [payload] = toInterviewNoteEvidence({
      ...scorecard(competency({ competencyId: RETRIEVAL, rating: 'clearly_shown', note: NOTE })),
      attempts: [explained],
    });
    expect(payload?.liveTask?.ownCode).toEqual({
      attemptId: explained.id,
      itemId: id(80),
      path: 'eval/grader.py',
      startLine: 40,
      endLine: 92,
    });
    const text = noteExcerpt({ note: NOTE, liveTask: payload?.liveTask });
    expect(text).toContain("About the candidate's own code: eval/grader.py, lines 40–92.");
    expect(JSON.stringify(payload) + text).not.toMatch(/synthetic-code|verified/i);
  });
});

describe('Scenario: Notes become interview_note evidence payloads', () => {
  it('a rated competency gives one payload with the author, the rating, the note and the interview', () => {
    expect(toInterviewNoteEvidence(scorecard(rated, competency({})))).toEqual([
      {
        kind: 'interview_note',
        interviewId: INTERVIEW,
        competencyId: RETRIEVAL,
        authorMemberId: AYESHA,
        rating: 'clearly_shown',
        note: NOTE,
      },
    ]);
  });

  // AIV-P2-055: the newest answered live task on a rated competency travels with its rating; nothing scores it.
  it('a rated competency with an answered live task carries the answer, the time taken, the policy and the disclosure', () => {
    const older = attempt({ id: id(71), revealedAt: at(-30), openedAt: at(-29), submittedAt: at(-20), answer: 'old' });
    const unanswered = attempt({
      id: id(72),
      revealedAt: at(30),
      status: 'revealed',
      openedAt: null,
      submittedAt: null,
    });
    const [payload] = toInterviewNoteEvidence({
      ...scorecard(competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: NOTE })),
      attempts: [older, attempt({}), unanswered, attempt({ id: id(73), competencyId: COST })],
    });
    expect(payload).toEqual({
      kind: 'interview_note',
      interviewId: INTERVIEW,
      competencyId: RETRIEVAL,
      authorMemberId: AYESHA,
      rating: 'partly_shown',
      note: NOTE,
      liveTask: {
        title: 'Fix the decline mix',
        answer: 'select decline_code, count(*) from auths group by 1',
        format: 'code',
        secondsTaken: 520,
        extraMinutes: 0,
        aiPolicy: 'allowed_with_disclosure',
        disclosure: 'Asked an assistant for the SQL syntax.',
        prompts: [],
      },
    });
  });
});

describe('Scenario: Rate only what was tested (AIV-P1-165 §12)', () => {
  it('one rated competency is enough: the one left unrated blocks nothing and carries no rating', () => {
    const one = draft(rated, competency({}));
    expect(nothingAssessed(one)).toBe(false);
    // SAFETY: mutation check: gave an unrated competency the rating 'not_shown' in assessedRatings -> this test failed
    // (Cost and reliability, never tested, was scored down).
    expect(assessedRatings(one).map((r) => r.competencyId)).toEqual([RETRIEVAL]);
    expect(toInterviewNoteEvidence(scorecard(rated, competency({}))).map((p) => p.competencyId)).toEqual([RETRIEVAL]);
  });

  it('a scorecard with nothing rated and nothing marked is not submitted', () => {
    expect(nothingAssessed(draft(competency({}), competency({ competencyId: RETRIEVAL })))).toBe(true);
    // An interview that tests no competency of the approved rubric has nothing to rate.
    expect(nothingAssessed(draft())).toBe(false);
  });

  // AIV-P1-274 (owner decision, 5 Dec 2026) reverses §12's "Not shown needs no note": it lowers evidence, so it says why.
  // SAFETY: mutation check: restored the exemption (`&& c.rating !== 'not_shown'`) in unexplained -> this test failed
  // (a Not shown with no note was no longer listed)
  it('every rating needs a note, "Not shown" included: what was asked and what was missing', () => {
    const notShown = competency({ rating: 'not_shown', note: ' ' });
    const partly = competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: ' ' });
    expect(unexplained(draft(notShown, partly))).toEqual([COST, RETRIEVAL]);
    expect(unexplained(draft({ ...notShown, note: NOTE }, { ...partly, note: NOTE }))).toEqual([]);
    // An unrated competency still needs none: it changes nothing and stays a gap.
    expect(unexplained(draft(competency({})))).toEqual([]);
  });
});

describe('AIV-P2-006: what a submit reads', () => {
  // SAFETY: mutation check: put the note limit back to 4,000 -> this test failed (a 1,001-character note was taken,
  // which the assessment then refuses as a reason, so the scorecard could never be submitted).
  it('a note is at most 1,000 characters, the most the assessment logs as a reason', () => {
    for (const [length, taken] of [
      [1000, true],
      [1001, false],
    ] as const) {
      const noted = {
        competencies: [competency({ rating: 'partly_shown', note: 'x'.repeat(length) })],
        recommendation: null,
      };
      expect(scorecardDraftSchema.safeParse(noted).success).toBe(taken);
    }
  });

  it('a rating with nothing under "What you saw or heard" blocks it; a competency not assessed needs no note', () => {
    const notAsked = competency({ questions: [{ text: 'Q', mark: 'not_asked' }], rating: 'not_shown' });
    const noNote = competency({ competencyId: RETRIEVAL, rating: 'partly_shown', note: ' ' });
    expect(unexplained({ competencies: [noNote, notAsked], recommendation: null })).toEqual([RETRIEVAL]);
  });

  it('rebuilds each competency on the questions shown now, keeping the marks stored for the same words', () => {
    const stored: ScorecardDraft = {
      competencies: [
        competency({
          rating: 'clearly_shown',
          note: NOTE,
          questions: [
            { text: 'Shown', mark: 'not_asked' },
            { text: 'Made up', mark: 'not_answered' },
          ],
        }),
      ],
      recommendation: 'shortlist',
    };
    expect(
      rebuildDraft(
        [
          { competencyId: COST, questions: ['Shown', 'Also shown'] },
          { competencyId: RETRIEVAL, questions: [] },
        ],
        stored,
      ),
    ).toEqual({
      competencies: [
        {
          competencyId: COST,
          rating: 'clearly_shown',
          note: NOTE,
          questions: [
            { text: 'Shown', mark: 'not_asked' },
            { text: 'Also shown', mark: null },
          ],
        },
        { competencyId: RETRIEVAL, rating: null, note: '', questions: [{ text: '', mark: null }] },
      ],
      recommendation: 'shortlist',
    });
  });
});

describe('Scenario: No AI or overall judgement of the person', () => {
  it('the schema holds a rating, a note and question marks per competency, and a recommendation: nothing else', () => {
    const schema = z.toJSONSchema(scorecardDraftSchema);
    expect(JSON.stringify(schema)).not.toMatch(/overall|summary|communication|english|confidence|attitude|soft|score/i);
    expect(schema).toMatchInlineSnapshot(`
      {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false,
        "properties": {
          "competencies": {
            "items": {
              "additionalProperties": false,
              "properties": {
                "competencyId": {
                  "format": "uuid",
                  "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$",
                  "type": "string",
                },
                "note": {
                  "maxLength": 1000,
                  "type": "string",
                },
                "questions": {
                  "items": {
                    "additionalProperties": false,
                    "properties": {
                      "mark": {
                        "anyOf": [
                          {
                            "enum": [
                              "answered",
                              "not_asked",
                              "not_answered",
                            ],
                            "type": "string",
                          },
                          {
                            "type": "null",
                          },
                        ],
                      },
                      "text": {
                        "maxLength": 2000,
                        "type": "string",
                      },
                    },
                    "required": [
                      "text",
                      "mark",
                    ],
                    "type": "object",
                  },
                  "maxItems": 20,
                  "type": "array",
                },
                "rating": {
                  "anyOf": [
                    {
                      "enum": [
                        "not_shown",
                        "partly_shown",
                        "clearly_shown",
                        "strongly_shown",
                      ],
                      "type": "string",
                    },
                    {
                      "type": "null",
                    },
                  ],
                },
              },
              "required": [
                "competencyId",
                "rating",
                "note",
                "questions",
              ],
              "type": "object",
            },
            "maxItems": 50,
            "type": "array",
          },
          "recommendation": {
            "anyOf": [
              {
                "enum": [
                  "shortlist",
                  "more_evidence",
                  "not_recommended",
                ],
                "type": "string",
              },
              {
                "type": "null",
              },
            ],
          },
        },
        "required": [
          "competencies",
          "recommendation",
        ],
        "type": "object",
      }
    `);
  });

  it('refuses a field the schema does not name', () => {
    expect(scorecardDraftSchema.safeParse({ ...draft(rated), overallScore: 4 }).success).toBe(false);
    expect(scorecardDraftSchema.safeParse(draft({ ...rated, confidence: 'high' } as DraftCompetency)).success).toBe(
      false,
    );
    expect(scorecardDraftSchema.safeParse(draft(rated)).success).toBe(true);
  });
});

describe('scorecardCompetencyIds (AIV-P1-473): every competency of the round can be rated', () => {
  const interview = { competencyIds: [COST], rubricVersionId: 'v2' };
  const rubric = { id: 'v2', competencies: [{ id: RETRIEVAL }, { id: COST }] };

  it("lists the round's own first, then the rest of its rubric version", () => {
    expect(scorecardCompetencyIds(interview, rubric)).toEqual([COST, RETRIEVAL]);
  });

  it('adds none from another version than the interview was planned on', () => {
    expect(scorecardCompetencyIds(interview, { ...rubric, id: 'v3' })).toEqual([COST]);
    expect(scorecardCompetencyIds(interview, null)).toEqual([COST]);
  });
});
