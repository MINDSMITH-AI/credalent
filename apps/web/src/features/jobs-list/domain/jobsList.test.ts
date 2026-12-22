import { describe, expect, it } from 'vitest';
import {
  actionOf,
  awaitingOf,
  interviewsHref,
  filterCounts,
  filterJobs,
  funnelOf,
  interviewCountsOf,
  jobHref,
  parseFilter,
  rubricLabel,
  statusOf,
  summaryOf,
  toJobRow,
  type JobRow,
} from './jobsList.ts';

const row = (title: string, more: Partial<JobRow>): JobRow => ({
  id: title,
  title,
  team: null,
  location: null,
  stage: 'collecting_evidence',
  rubric: { approved: true, latest: 'approved' },
  imported: 0,
  assessed: 0,
  backed: 0,
  shortlisted: 0,
  interviews: null,
  client: null,
  workMode: null,
  ...more,
});
const draft = { stage: 'defining_rubric', rubric: { approved: false, latest: 'draft' } } as const;

describe('interview counts on a card', () => {
  it('reads 0 on an approved job with no interview, and not yet available before approval', () => {
    expect(interviewCountsOf(row('a', {}))).toEqual({
      toSchedule: 0,
      upcoming: 0,
      scorecardsDue: 0,
      scorecardsToFill: 0,
    });
    expect(interviewCountsOf(row('a', draft))).toBeNull();
  });
});

describe('AIV-P1-670: a job is in exactly one tab', () => {
  const rows = [
    row('Scoring guide not approved', draft),
    row('Approved, collecting evidence', {}),
    row('Approved, Round 1', { stage: 'round_1' }),
    row('Approved, decision', { stage: 'decision' }),
    row('Closed', { stage: 'closed' }),
    // A closed job whose guide was never approved is closed, not a draft (AIV-P1-206).
    row('Closed draft', { stage: 'closed', rubric: { approved: false, latest: 'draft' } }),
  ];

  it.each([
    ['Scoring guide not approved', 'drafts'],
    ['Approved, collecting evidence', 'active'],
    ['Approved, Round 1', 'active'],
    ['Approved, decision', 'active'],
    ['Closed', 'closed'],
    ['Closed draft', 'closed'],
  ] as const)('%s is under %s and no other tab', (title, tab) => {
    const where = (['active', 'drafts', 'closed'] as const).filter((f) =>
      filterJobs(rows, f).some((r) => r.title === title),
    );
    expect(where).toEqual([tab]);
  });

  it('the three counts add up to every job', () => {
    expect(filterCounts(rows)).toEqual({ active: 3, drafts: 1, closed: 2 });
  });

  it('the retired filter values open Drafts, an unknown one reads as Open', () => {
    expect(parseFilter('rubricNotApproved')).toBe('drafts');
    expect(parseFilter('nonsense')).toBe('active');
    expect(parseFilter(null)).toBe('active');
  });

  it('maps a job to its status word', () => {
    expect(statusOf(row('a', draft))).toBe('draft');
    expect(statusOf(row('a', {}))).toBe('open');
    expect(statusOf(row('a', { stage: 'closed' }))).toBe('closed');
  });
});

describe('AIV-P1-670: the card', () => {
  it('shows the three figures for an open job and a dash, never 0, for a draft', () => {
    expect(funnelOf(row('a', { imported: 6, assessed: 6, shortlisted: 3 }))).toEqual([6, 6, 3]);
    expect(funnelOf(row('a', {}))).toEqual([0, 0, 0]);
    expect(funnelOf(row('a', draft))).toBeNull();
  });

  it('has one action: Finish job, Add CVs with no CVs, else See shortlist', () => {
    expect(actionOf(row('a', draft), true)).toBe('finish');
    expect(actionOf(row('a', {}), true)).toBe('addCvs');
    expect(actionOf(row('a', { imported: 2 }), true)).toBe('shortlist');
    // A member who may not import is never offered it.
    expect(actionOf(row('a', {}), false)).toBe('shortlist');
    expect(actionOf(row('a', { stage: 'closed' }), true)).toBe('shortlist');
  });

  it('builds the summary line from facts on the row, naming no one', () => {
    expect(summaryOf(row('a', draft))).toEqual({ kind: 'saved' });
    for (const [latest, kind] of [
      [null, 'draft'],
      ['awaiting_approval', 'saved'],
      ['returned', 'returned'],
    ] as const)
      expect(summaryOf(row('a', { ...draft, rubric: { approved: false, latest } }))).toEqual({ kind });
    expect(summaryOf(row('a', {}))).toEqual({ kind: 'noCvs' });
    expect(summaryOf(row('a', { imported: 3 }))).toEqual({ kind: 'notAssessed', count: 3 });
    const best = { backed: 82, upTo: 90 };
    expect(summaryOf(row('a', { imported: 3, assessed: 3, best }))).toEqual({ kind: 'top', best });
    expect(summaryOf(row('a', { stage: 'closed' }))).toEqual({ kind: 'closed' });
  });

  it('carries the work mode from the job', () => {
    const job = {
      id: 'j',
      title: 'T',
      team: null,
      location: 'Dubai',
      stage: 'collecting_evidence',
      workPattern: 'hybrid',
    };
    const made = toJobRow(
      job as never,
      { imported: 1, assessed: 0, backed: 0, shortlisted: 0, interviews: null },
      'Meridian Digital',
    );
    expect(made).toMatchObject({ workMode: 'hybrid', client: 'Meridian Digital', location: 'Dubai' });
  });
});

describe('Rubric label and job link', () => {
  it('names the rubric by whether a version is in force', () => {
    expect(rubricLabel({ approved: true, latest: 'approved' })).toBe('approved');
    expect(rubricLabel({ approved: false, latest: 'returned' })).toBe('returned');
    expect(rubricLabel({ approved: false, latest: 'awaiting_approval' })).toBe('draft');
  });

  it('opens the scoring guide until one is approved, then the ranked candidates', () => {
    expect(jobHref(row('j', draft))).toBe('/app/jobs/j/rubric');
    expect(jobHref(row('j', {}))).toBe('/app/jobs/j/candidates');
  });
});

describe('AIV-P1-711: interview counts and the one next action', () => {
  const counts = { toSchedule: 2, upcoming: 3, scorecardsDue: 1, scorecardsToFill: 1 };
  it('a scorecard due is the next action, then people to schedule (for those who may), then the shortlist', () => {
    expect(actionOf(row('j', { interviews: counts, imported: 3 }), true)).toBe('openScorecard');
    expect(
      actionOf(row('j', { interviews: { ...counts, scorecardsDue: 0, scorecardsToFill: 0 }, imported: 3 }), true),
    ).toBe('schedule');
    expect(
      actionOf(row('j', { interviews: { ...counts, scorecardsDue: 0, scorecardsToFill: 0 }, imported: 3 }), false),
    ).toBe('shortlist');
    expect(actionOf(row('j', { interviews: counts }), true)).toBe('openScorecard');
  });

  it('awaiting review is assessed minus shortlisted, and not available before approval or without shortlist access', () => {
    expect(awaitingOf(row('j', { assessed: 64, shortlisted: 4 }))).toBe(60);
    expect(awaitingOf(row('j', { assessed: 2, shortlisted: 5 }))).toBe(0);
    expect(awaitingOf(row('j', { ...draft, assessed: 0 }))).toBeNull();
    expect(awaitingOf(row('j', { assessed: 6, shortlisted: null }))).toBeNull();
  });

  it("a count links to the job's Interviews tab with its summary tab", () => {
    expect(interviewsHref('j', 'to-schedule')).toBe('/app/jobs/j/interviews?tab=to-schedule');
  });
});
