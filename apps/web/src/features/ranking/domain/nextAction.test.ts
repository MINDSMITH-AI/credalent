import type { Stage } from '@credalent/intake';
import { describe, expect, it } from 'vitest';
import { nextAction, type NextAction } from './nextAction.ts';
import type { CandidateRow, RowInterview } from './ranking.ts';

// AIV-P1-332: "Next step by stage", one rule for the ranking and Candidates. Synthetic cast (docs/00-product/personas.md).

const score = (backedScore: number, verifiedScore: number | null): CandidateRow['score'] => ({
  rank: 1,
  backedScore,
  upperBound: 90,
  verifiedScore,
  meetsNeed: 0,
  competencyCount: 5,
  confidence: 'Low',
  missing: [],
  investigate: [],
  skills: [],
  band: null,
  assessedAt: new Date('2026-12-05T08:00:00.000Z'),
});
const round = (status: RowInterview['status'], n = 1): RowInterview => ({
  id: `i-${n}`,
  round: n,
  roundName: null,
  status,
  scheduledAt: null,
  today: false,
});
const strong = score(80, 60);
const thin = score(20, null);

describe('nextAction', () => {
  it.each<[string, Stage, CandidateRow['score'], RowInterview | undefined, boolean, NextAction | null]>([
    [
      'Sara Okafor, Round 1 complete',
      'interview',
      strong,
      round('completed'),
      false,
      { kind: 'recordDecision', round: 1, roundName: null },
    ],
    [
      'Arjun Menon, Round 2 booked',
      'round2_shortlist',
      strong,
      round('scheduled', 2),
      false,
      { kind: 'openRound', interviewId: 'i-2', round: 2, roundName: null },
    ],
    ['Priya Nair, ranked', 'first_pass_done', strong, undefined, false, { kind: 'invite' }],
    ['Omar Haddad, needs evidence', 'assessing', thin, undefined, false, { kind: 'requestEvidence' }],
    ['strong match, little verified', 'assessing', score(75, 10), undefined, false, { kind: 'requestEvidence' }],
    ['chosen, no round yet', 'interview', strong, undefined, false, { kind: 'schedule', round: 1, roundName: null }],
    [
      'a round to schedule',
      'interview',
      strong,
      round('to_schedule'),
      false,
      { kind: 'schedule', round: 1, roundName: null },
    ],
    [
      'an interview under way',
      'interview',
      strong,
      round('in_progress'),
      false,
      { kind: 'openScorecard', interviewId: 'i-1' },
    ],
    [
      'a scorecard due',
      'interview',
      strong,
      round('scorecard_due'),
      false,
      { kind: 'openScorecard', interviewId: 'i-1' },
    ],
    [
      'Round 2 shortlist after Round 1',
      'round2_shortlist',
      strong,
      round('completed'),
      false,
      { kind: 'schedule', round: 2, roundName: null, after: round('completed')?.id },
    ],
    ['in an undecided pack', 'interview', strong, round('completed'), true, { kind: 'openPack' }],
    ['not advanced', 'not_advanced', strong, round('completed'), false, null],
    ['withdrawn', 'withdrawn', strong, undefined, false, null],
    ['saved for later', 'in_pool', strong, undefined, false, null],
    ['removed from the job', 'removed', strong, undefined, false, null],
    ['not assessed yet', 'new', null, undefined, false, null],
  ])('%s', (_, stage, s, interview, inPack, expected) => {
    expect(
      nextAction({ stage, score: s, ...(interview && { interview }), ...(inPack && { inPack: true as const }) }),
    ).toEqual(expected);
  });

  // AIV-P1-783 (F96).
  it.each<[string, Parameters<typeof nextAction>[0], NextAction | null]>([
    ['thin evidence', { stage: 'assessing', score: thin }, { kind: 'reviewAnswers' }],
    ['a strong match', { stage: 'assessing', score: strong }, { kind: 'reviewAnswers' }],
    ['no evidence to score', { stage: 'assessing', score: null, noEvidence: true }, { kind: 'reviewAnswers' }],
    ['not assessed yet', { stage: 'new', score: null }, null],
    [
      'chosen for interview since',
      { stage: 'interview', score: strong },
      { kind: 'schedule', round: 1, roundName: null },
    ],
  ])('an answered request, %s', (_, row, expected) => {
    expect(nextAction({ ...row, request: 'answered' })).toEqual(expected);
  });

  it('a request still waiting changes no step', () => {
    expect(nextAction({ stage: 'assessing', score: thin, request: 'opened' })).toEqual({ kind: 'requestEvidence' });
  });

  it('asks for evidence from someone assessed with no evidence to score (AIV-P1-325)', () => {
    expect(nextAction({ stage: 'assessing', score: null, noEvidence: true })).toEqual({ kind: 'requestEvidence' });
  });

  // SAFETY: mutation check: returned { kind: 'invite' } for every assessed row -> 'Omar Haddad, needs evidence' failed
  it('never invites on thin evidence: it asks for evidence first (a gap, never a rejection)', () => {
    expect(nextAction({ stage: 'assessing', score: score(0, null) })).toEqual({ kind: 'requestEvidence' });
  });
});
