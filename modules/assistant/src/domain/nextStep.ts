import { chosenOrDecided, type Stage } from '@credalent/intake';

/** What a job's next step is read from: its scoring guide, its applications and its interviews under way. */
export type StepFacts = {
  /** The job's latest scoring guide: `approved`, `awaiting_approval`, or anything else while it is still being written. */
  rubric: string;
  stages: readonly Stage[];
  /** The status of each ongoing interview on the job. */
  interviews: readonly string[];
};

const people = (count: number) => (count === 1 ? '1 person' : `${count} people`);

/**
 * The one step that is open on a job and closest to closing it, in words, with the page where a person does it
 * (AIV-P1-786, F157). It names work for a person and never says whom to choose (AGENTS.md 1.5).
 */
export function nextStep(jobId: string, { rubric, stages, interviews }: StepFacts): { text: string; href: string } {
  const at = (page: string) => `/app/jobs/${jobId}/${page}`;
  if (rubric === 'awaiting_approval') return { text: 'get the scoring guide approved', href: at('rubric') };
  if (rubric !== 'approved') return { text: 'finish and approve the scoring guide', href: at('rubric') };
  const on = stages.filter((s) => s !== 'removed' && s !== 'withdrawn' && s !== 'in_pool');
  if (on.length === 0) return { text: 'add CVs', href: at('import') };
  const waiting = (status: string) => interviews.filter((s) => s === status).length;
  const interview = (text: string, count: number) => ({ text: `${text} ${people(count)}`, href: at('interviews') });
  if (waiting('scorecard_due')) return interview('submit the scorecard for', waiting('scorecard_due'));
  if (waiting('in_progress')) return interview('finish the interview of', waiting('in_progress'));
  if (waiting('to_schedule')) return interview('set an interview time for', waiting('to_schedule'));
  if (interviews.length) return interview('hold the interview of', interviews.length);
  const undecided = on.filter((s) => s !== 'round2_shortlist' && s !== 'not_advanced').length;
  if (undecided === 0) return { text: 'close the job, as everyone has a decision', href: at('candidates') };
  return on.some(chosenOrDecided)
    ? { text: `record a decision for ${people(undecided)}`, href: at('pack') }
    : { text: `choose whom to interview among ${people(undecided)}`, href: at('candidates') };
}
