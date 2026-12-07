import { describe, expect, it } from 'vitest';
import { candidateStage, type InterviewState, type RecruiterStage } from './stage.ts';

const held: InterviewState = { round: 1, status: 'completed' };
const booked = (round: number): InterviewState => ({ round, status: 'scheduled' });

describe('candidateStage (AIV-P3-012)', () => {
  it.each<[RecruiterStage, string]>([
    ['new', 'received'],
    ['first_pass_done', 'received'],
    ['assessing', 'evidence_reviewed'],
    ['interview', 'evidence_reviewed'],
    ['in_process', 'evidence_reviewed'],
    ['in_pool', 'evidence_reviewed'],
    ['round2_shortlist', 'evidence_reviewed'],
    ['not_advanced', 'not_taken_forward'],
    ['withdrawn', 'withdrawn'],
  ])('Scenario Outline: Stage wording: %s reads %s', (stage, expected) => {
    expect(candidateStage(stage, [], false)).toEqual({ stage: expected, round: null });
  });

  it.each<[string, RecruiterStage, InterviewState[], string, number | null]>([
    ['Round 1 was held', 'interview', [held], 'round_complete', 1],
    ['its time has passed', 'interview', [{ round: 1, status: 'scorecard_due' }], 'round_complete', 1],
    ['one of a panel is still to come', 'interview', [held, booked(1)], 'interview_scheduled', 1],
    ['Round 2 is booked', 'round2_shortlist', [held, booked(2)], 'interview_scheduled', 2],
    ['Round 2 was held', 'round2_shortlist', [held, { round: 2, status: 'completed' }], 'round_complete', 2],
    ['Round 1 is decided', 'round2_shortlist', [held], 'round_decided', 1],
    ['no time is set yet', 'interview', [{ round: 1, status: 'to_schedule' }], 'evidence_reviewed', null],
    ['the interview was cancelled', 'interview', [{ round: 1, status: 'cancelled' }], 'evidence_reviewed', null],
    ['they were not taken forward', 'not_advanced', [held], 'not_taken_forward', null],
  ])('interviews: %s', (_name, stage, interviews, expected, round) => {
    expect(candidateStage(stage, interviews, false)).toEqual({ stage: expected, round });
  });

  it('a waiting request is the stage only until an interview', () => {
    expect(candidateStage('new', [], true).stage).toBe('evidence_requested');
    expect(candidateStage('assessing', [], true).stage).toBe('evidence_requested');
    expect(candidateStage('interview', [held], true).stage).toBe('round_complete');
    expect(candidateStage('withdrawn', [], true).stage).toBe('withdrawn');
  });
});
