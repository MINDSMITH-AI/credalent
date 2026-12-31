import { describe, expect, it } from 'vitest';
import { nextStep, type StepFacts } from './nextStep.ts';

const facts = (over: Partial<StepFacts>): StepFacts => ({
  rubric: 'approved',
  stages: ['assessing'],
  interviews: [],
  ...over,
});

describe("a job's next step, from what is open on it (AIV-P1-786, F157)", () => {
  it.each<[string, Partial<StepFacts>, string, string]>([
    ['no guide', { rubric: 'not started' }, 'finish and approve the scoring guide', 'rubric'],
    ['a guide waiting', { rubric: 'awaiting_approval' }, 'get the scoring guide approved', 'rubric'],
    ['nobody on it', { stages: ['removed', 'withdrawn'] }, 'add CVs', 'import'],
    ['nobody chosen', { stages: ['assessing', 'new'] }, 'choose whom to interview among 2 people', 'candidates'],
    ['no time set', { interviews: ['to_schedule', 'scheduled'] }, 'set an interview time for 1 person', 'interviews'],
    [
      'a scorecard owed',
      { interviews: ['to_schedule', 'scorecard_due'] },
      'submit the scorecard for 1 person',
      'interviews',
    ],
    ['an interview booked', { interviews: ['scheduled'] }, 'hold the interview of 1 person', 'interviews'],
    ['one under way', { interviews: ['to_schedule', 'in_progress'] }, 'finish the interview of 1 person', 'interviews'],
    ['no decision', { stages: ['interview', 'assessing'] }, 'record a decision for 2 people', 'pack'],
    [
      'everyone decided',
      { stages: ['round2_shortlist', 'not_advanced', 'removed'] },
      'close the job, as everyone has a decision',
      'candidates',
    ],
  ])('%s', (_case, over, text, page) => {
    expect(nextStep('j1', facts(over))).toEqual({ text, href: `/app/jobs/j1/${page}` });
  });
});
