import { describe, expect, it } from 'vitest';
import { applyFilters, filterOptions, firstTab, knownFilters, parseFilters, parseTab, splitTabs } from './filters.ts';
import type { InterviewRow } from './interviews.ts';

const JOB_A = '0190d4a2-0000-7000-9000-00000000000a';
const JOB_B = '0190d4a2-0000-7000-9000-00000000000b';
const row = (over: Partial<InterviewRow>): InterviewRow =>
  ({
    id: 'i',
    candidate: 'Sara Al Qahtani',
    job: 'Senior AI Engineer',
    jobId: JOB_A,
    round: 1,
    roundName: null,
    interviewer: null,
    interviewerUserId: 'u1',
    scheduledAt: null,
    today: false,
    status: 'scheduled',
    dueDays: null,
    ...over,
  }) as InterviewRow;

describe('parseFilters', () => {
  it('keeps ids and fixed values and drops everything else', () => {
    const params = new URLSearchParams({
      job: JOB_A,
      round: '2',
      status: 'scorecard_due',
      interviewer: 'Ayesha',
      q: 'Sara',
    });
    expect(parseFilters(params)).toEqual({ job: JOB_A, round: 2, status: 'scorecard_due' });
  });
});

describe('applyFilters', () => {
  const rows = [row({ id: '1' }), row({ id: '2', jobId: JOB_B, round: 2, candidate: 'Omar Haddad' })];
  it('filters by job, round and a part of the name', () => {
    expect(applyFilters(rows, { job: JOB_B }).map((r) => r.id)).toEqual(['2']);
    expect(applyFilters(rows, { round: 1 }).map((r) => r.id)).toEqual(['1']);
    expect(applyFilters(rows, {}, ' sara ').map((r) => r.id)).toEqual(['1']);
    expect(applyFilters(rows, { job: JOB_B }, 'sara')).toEqual([]);
  });
});

describe('splitTabs', () => {
  it('sorts rows into the tabs and puts the most overdue scorecard first', () => {
    const by = splitTabs({
      ongoing: [
        row({ id: 'a', today: true }),
        row({ id: 'b' }),
        row({ id: 'c', status: 'to_schedule' }),
        row({ id: 'd', status: 'scorecard_due', dueDays: 1 }),
        row({ id: 'e', status: 'scorecard_due', dueDays: 2 }),
        row({ id: 'f', status: 'in_progress' }),
      ],
      completed: [row({ id: 'g', status: 'completed' })],
      cancelled: [],
    });
    expect(by.today.map((r) => r.id)).toEqual(['a', 'f']);
    expect(by.upcoming.map((r) => r.id)).toEqual(['b']);
    expect(by['to-schedule'].map((r) => r.id)).toEqual(['c']);
    expect(by['scorecards-due'].map((r) => r.id)).toEqual(['e', 'd']);
    expect(by.completed.map((r) => r.id)).toEqual(['g']);
    expect(firstTab(by)).toBe('all');
    expect(by.all).toHaveLength(6);
    expect(firstTab(splitTabs({ ongoing: [], completed: [], cancelled: [] }))).toBe('all');
    expect(firstTab(splitTabs({ ongoing: [], completed: by.completed, cancelled: [] }))).toBe('completed');
  });
});

describe('filterOptions', () => {
  it('offers each job, round and interviewer once', () => {
    const o = filterOptions([row({}), row({ id: '2' }), row({ id: '3', round: 2, jobId: JOB_B, job: 'QA' })]);
    expect(o.jobs.map((j) => j.label)).toEqual(['QA', 'Senior AI Engineer']);
    expect(o.rounds.map((r) => r.round)).toEqual([1, 2]);
    expect(o.interviewers).toHaveLength(1);
  });
});

describe('knownFilters', () => {
  // SAFETY: mutation check: returned the filters unchanged -> 'drops a job the member cannot see' failed.
  it('drops a job the member cannot see or that does not exist, and keeps a known one', () => {
    expect(knownFilters({ job: JOB_B, round: 1 }, [{ value: JOB_A }])).toEqual({ round: 1 });
    expect(knownFilters({ job: JOB_A, round: 1 }, [{ value: JOB_A }])).toEqual({ job: JOB_A, round: 1 });
  });
});

describe('the job tab (AIV-P1-713)', () => {
  it('has no Today, reads what is on today as Upcoming, and falls back on an unknown tab', () => {
    const lists = {
      ongoing: [row({ id: 'a', today: true }), row({ id: 'c', status: 'to_schedule' })],
      completed: [],
      cancelled: [],
    };
    const by = splitTabs(lists, 'job');
    expect(by.upcoming.map((r) => r.id)).toEqual(['a']);
    expect(firstTab(by, 'job')).toBe('to-schedule');
    expect(parseTab('today', 'job')).toBeNull();
    expect(parseTab('scorecards-due', 'job')).toBe('scorecards-due');
    expect(parseTab('bogus')).toBeNull();
  });
});
