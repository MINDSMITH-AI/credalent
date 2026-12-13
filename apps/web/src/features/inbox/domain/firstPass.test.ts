import { describe, expect, it } from 'vitest';
import { everyoneDone, FIRST_PASS_MAX, notYetAssessed } from './firstPass.ts';
import { shownColumns, shownViews, type InboxData, type InboxRow } from './inbox.ts';

// AIV-P1-333: "Run first pass on N", and the views and columns the Inbox hides when empty. Synthetic cast only.
const DONE: InboxRow['firstPass'] = {
  status: 'done',
  backed: 2,
  of: 3,
  mustHaves: [
    { name: null, status: 'backed' },
    { name: null, status: 'backed' },
    { name: null, status: 'claim' },
  ],
  nextStep: 'assess_fully',
  restsOn: null,
};
const row = (personId: string, firstPass: InboxRow['firstPass'], over: Partial<InboxRow> = {}): InboxRow => ({
  personId,
  name: personId,
  sources: ['careers_page'],
  jobId: 'j-ai',
  jobTitle: 'Senior AI Engineer',
  jobs: 1,
  sameCv: false,
  applicationId: `a-${personId}`,
  applicationIds: [`a-${personId}`],
  firstPass,
  submittedAt: null,
  latest: new Date('2026-11-16T08:00:00.000Z'),
  needsLook: false,
  answered: false,
  ...over,
});
const data = (rows: InboxRow[]): InboxData => ({
  rows,
  worth: [],
});

describe('Scenario: Inbox offers the first pass', () => {
  it('runs on the people with no first pass, never on one waiting for scoring guide approval or already done', () => {
    const rows = [
      row('p-omar', { status: 'pending' }),
      row('p-sara', DONE),
      row('p-huda', { status: 'awaiting_rubric' }),
      // A CV that needs a look (unreadable, or its mapping failed or was refused) is a person's to read.
      row('p-sneha', { status: 'pending' }, { needsLook: true }),
    ];
    expect(notYetAssessed(rows).map((r) => r.personId)).toEqual(['p-omar']);
  });

  it(`takes at most ${FIRST_PASS_MAX} in one run`, () => {
    const rows = Array.from({ length: FIRST_PASS_MAX + 3 }, (_, i) => row(`p-${i}`, { status: 'pending' }));
    expect(notYetAssessed(rows)).toHaveLength(FIRST_PASS_MAX);
  });
});

describe('Scenario: Nothing to triage', () => {
  it('everyone with a first pass links to their job’s ranking, or Candidates across several jobs', () => {
    expect(everyoneDone([row('p-sara', DONE)])).toEqual({ href: '/app/jobs/j-ai/candidates', several: false });
    expect(everyoneDone([row('p-sara', DONE), row('p-mark', DONE, { jobId: 'j-qa' })])).toEqual({
      href: '/app/candidates',
      several: true,
    });
    expect(everyoneDone([row('p-sara', DONE), row('p-omar', { status: 'pending' })])).toBeNull();
    expect(everyoneDone([])).toBeNull();
  });
});

describe('Scenario: Empty views and columns are hidden', () => {
  it('offers only the views with people, and the open one', () => {
    const d = data([row('p-omar', { status: 'pending' }), row('p-sara', DONE)]);
    expect(shownViews(d, 'everyone')).toEqual(['everyone']);
    expect(shownViews(d, 'submitted')).toEqual(['submitted', 'everyone']);
    const several = data([row('p-tarek', DONE, { jobs: 2, needsLook: true })]);
    expect(shownViews(several, 'everyone')).toEqual(['needsLook', 'severalJobs', 'everyone']);
  });

  it('draws no column every shown row leaves empty', () => {
    expect(shownColumns([row('p-omar', { status: 'pending' })])).toEqual(['person', 'appliedTo', 'firstPass']);
    expect(shownColumns([row('p-omar', { status: 'pending' }), row('p-sara', DONE)])).toEqual([
      'person',
      'appliedTo',
      'firstPass',
      'restsOn',
      'nextStep',
    ]);
    expect(shownColumns([row('p-anna', { status: 'pending' }, { submittedAt: new Date() })])).toContain('flags');
    expect(shownColumns([])).toHaveLength(6);
  });
});
