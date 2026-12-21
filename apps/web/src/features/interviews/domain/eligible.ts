import type { InterviewRow } from './interviews.ts';

// AIV-P1-717: who the Schedule dialog may offer. The rows are the interviews already planned for the shortlist with no
// time yet, one per person and round, so a person with a Round 1 interview is never offered Round 1 again, and a person
// not chosen for interview is not offered at all. The server refuses a second booking of the round as well.

/** The jobs among `rows`, once each, by title. */
export function jobChoices(rows: InterviewRow[]) {
  const jobs = new Map(rows.map((row) => [row.jobId, row.job]));
  return [...jobs].map(([value, label]) => ({ value, label })).toSorted((a, b) => a.label.localeCompare(b.label));
}

/** The choices for one job; none until a job is chosen. */
export const peopleOf = (rows: InterviewRow[], jobId: string) =>
  jobId ? rows.filter((row) => row.jobId === jobId && row.status === 'to_schedule' && row.scheduledAt === null) : [];
