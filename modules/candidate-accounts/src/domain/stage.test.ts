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
    // Removed from the job by a recruiter (AIV-P1-465): never "Withdrawn", and no reason.
    ['removed', 'not_taken_forward'],
  ])('Scenario Outline: Stage wording: %s reads %s', (stage, expected) => {
    expect(candidateStage(stage, [], 3, false)).toEqual({ stage: expected, round: null });
  });

  it.each<[string, RecruiterStage, InterviewState[], string, number | null]>([
    ['Round 1 was held', 'interview', [held], 'round_complete', 1],
    ['its time has passed', 'interview', [{ round: 1, status: 'scorecard_due' }], 'round_complete', 1],
    ['one of a panel is still to come', 'interview', [held, booked(1)], 'interview_scheduled', 1],
    ['Round 2 is booked', 'round2_shortlist', [held, booked(2)], 'interview_scheduled', 2],
    ['Round 2 was held', 'round2_shortlist', [held, { round: 2, status: 'completed' }], 'round_complete', 2],
    ['Round 1 is decided', 'round2_shortlist', [held], 'round_over', 1],
    ['Round 2 is planned with no time yet', 'interview', [held, { round: 2, status: 'to_schedule' }], 'round_over', 1],
    ['a planned Round 2 was cancelled', 'interview', [held, { round: 2, status: 'cancelled' }], 'round_complete', 1],
    ['the last round was held', 'round2_shortlist', [held, { round: 3, status: 'completed' }], 'round_over', 3],
    ['the interviewer started it', 'interview', [{ round: 1, status: 'in_progress' }], 'round_complete', 1],
    ['no time is set yet', 'interview', [{ round: 1, status: 'to_schedule' }], 'evidence_reviewed', null],
    ['the interview was cancelled', 'interview', [{ round: 1, status: 'cancelled' }], 'evidence_reviewed', null],
    ['they were not taken forward', 'not_advanced', [held], 'not_taken_forward', null],
  ])('interviews: %s', (_name, stage, interviews, expected, round) => {
    expect(candidateStage(stage, interviews, 3, false)).toEqual({ stage: expected, round });
  });

  it('a waiting request is the stage only until an interview', () => {
    expect(candidateStage('new', [], 3, true).stage).toBe('evidence_requested');
    expect(candidateStage('assessing', [], 3, true).stage).toBe('evidence_requested');
    expect(candidateStage('interview', [held], 3, true).stage).toBe('round_complete');
    expect(candidateStage('withdrawn', [], 3, true).stage).toBe('withdrawn');
  });
});
