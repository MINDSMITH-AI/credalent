import { describe, expect, it } from 'vitest';
import { jobChoices, peopleOf } from './eligible.ts';
import type { InterviewRow } from './interviews.ts';

const row = (over: Partial<InterviewRow>) =>
  ({
    id: 'i',
    jobId: 'a',
    job: 'Senior AI Engineer',
    status: 'to_schedule',
    scheduledAt: null,
    ...over,
  }) as InterviewRow;

describe('who the Schedule dialog offers (AIV-P1-717)', () => {
  const rows = [
    row({ id: '1' }),
    row({ id: '2', jobId: 'b', job: 'QA Automation Engineer' }),
    row({ id: '3', status: 'scheduled', scheduledAt: '2026-12-22T09:00:00Z' }),
  ];
  it('lists each job once and offers nobody before a job is chosen', () => {
    expect(jobChoices(rows).map((j) => j.label)).toEqual(['QA Automation Engineer', 'Senior AI Engineer']);
    expect(peopleOf(rows, '')).toEqual([]);
  });
  // SAFETY: mutation check: dropped the status check -> 'offers only unbooked interviews of the chosen job' failed.
  it('offers only unbooked interviews of the chosen job, so a booked round is not offered again', () => {
    expect(peopleOf(rows, 'a').map((r) => r.id)).toEqual(['1']);
    expect(peopleOf(rows, 'b').map((r) => r.id)).toEqual(['2']);
  });
});
