import type { JobFirstPasses, NextStep } from '@credalent/assessment';
import { worthYourTime } from '@credalent/assessment';
import type { NewApplication, Source } from '@credalent/intake';
import { describe, expect, it } from 'vitest';
import {
  PAGE_SIZE,
  parseView,
  rowsFromSource,
  rowsInView,
  sourcesIn,
  toInbox,
  type InboxJob,
  type InboxRow,
} from './inbox.ts';

// AIV-P1-021: the Inbox fold. The Inbox artboard's applicants, synthetic cast only (docs/00-product/personas.md).
const day = (d: number, h = 8) => new Date(Date.UTC(2026, 10, d, h));

const application = (
  personId: string,
  displayName: string,
  arrivals: [Source, Date, cvHash?: string][],
  submittedToClientAt: Date | null = null,
): NewApplication => ({
  applicationId: `a-${personId}-${arrivals[0]?.[1].toISOString()}`,
  personId,
  displayName,
  submittedToClientAt,
  arrivals: arrivals.map(([source, receivedAt, cvHash]) => ({ source, receivedAt, cvHash: cvHash ?? null })),
});
const pass = (candidateId: string, backed: number, nextStep: NextStep) => ({
  candidateId,
  resultId: `r-${candidateId}`,
  backed,
  mustHaves: [0, 1, 2].map((i) => ({
    competencyId: `c${i}`,
    status: i < backed ? ('backed' as const) : ('claim' as const),
    itemIds: [],
  })),
  nextStep,
  restsOn: null,
});
const ready = (...firstPasses: ReturnType<typeof pass>[]): JobFirstPasses => ({ status: 'ready', firstPasses });

const QA: InboxJob = {
  id: 'j-qa',
  title: 'QA Automation Engineer',
  applications: [
    application('p-fatima', 'Fatima Al Hammadi', [
      ['linkedin', day(14)],
      ['referral', day(15)],
    ]),
    application('p-mark', 'Mark Reyes', [['whatsapp', day(16)]]),
  ],
  firstPasses: ready(pass('p-fatima', 3, 'assess_fully'), pass('p-mark', 2, 'request_work_sample')),
};
const AI: InboxJob = {
  id: 'j-ai',
  title: 'Senior AI Engineer',
  applications: [
    application('p-paolo', 'Paolo Garcia', [['email', day(15)]]),
    application('p-anna', 'Anna Schmidt', [['referral', day(15)]], day(3)),
    application('p-youssef', 'Youssef Aziz', [['linkedin', day(16)]]),
    // Not reached by the worker yet: no first pass.
    application('p-sneha', 'Sneha Iyer', [['careers_page', day(16, 9)]]),
  ],
  firstPasses: ready(
    pass('p-paolo', 0, 'request_evidence'),
    pass('p-anna', 2, 'check_before_acting'),
    pass('p-youssef', 1, 'request_evidence'),
  ),
  // AIV-P1-267: Sneha's CV could not be read automatically: a person reads it.
  needsLook: new Set(['p-sneha']),
};
const BACKEND: InboxJob = {
  id: 'j-be',
  title: 'Staff Backend Engineer',
  applications: [application('p-youssef', 'Youssef Aziz', [['linkedin', day(16, 10)]])],
  firstPasses: { status: 'awaiting_rubric' },
};

const inbox = toInbox([QA, AI, BACKEND], worthYourTime);
const names = (view: Parameters<typeof rowsInView>[1]) => rowsInView(inbox, view).map((row) => row.name);

describe('Scenario: Header and views', () => {
  it('merges arrivals into one row per person', () => {
    expect(inbox.rows).toHaveLength(6);
  });

  it('fills each view by its rule', () => {
    expect(names('worth')).toEqual(['Fatima Al Hammadi', 'Mark Reyes', 'Anna Schmidt']);
    expect(names('needsEvidence')).toEqual(['Mark Reyes', 'Youssef Aziz', 'Paolo Garcia']);
    expect(names('needsLook')).toEqual(['Sneha Iyer']);
    expect(names('severalJobs')).toEqual(['Youssef Aziz']);
    expect(names('submitted')).toEqual(['Anna Schmidt']);
  });

  // AIV-P1-276. SAFETY: mutation check: kept answered rows in "Needs evidence" -> this test failed
  it('a row carries its open request status chip on the job shown, and none without one (AIV-P2-163)', () => {
    const data = toInbox(
      [QA, { ...AI, requests: new Map([['p-paolo', 'sentByLink' as const]]) }, BACKEND],
      worthYourTime,
    );
    expect(data.rows.find((row) => row.personId === 'p-paolo')?.request).toBe('sentByLink');
    expect(data.rows.filter((row) => row.request !== undefined)).toHaveLength(1);
  });

  it('someone who answered the request reviews the answer: out of "Needs evidence", no longer asked again', () => {
    const answered = toInbox([QA, { ...AI, answered: new Set(['p-paolo']) }, BACKEND], worthYourTime);
    const paolo = answered.rows.find((row) => row.personId === 'p-paolo');
    expect(paolo?.answered).toBe(true);
    expect(rowsInView(answered, 'needsEvidence').map((row) => row.name)).not.toContain('Paolo Garcia');
    expect(rowsInView(answered, 'everyone').map((row) => row.name)).toContain('Paolo Garcia');
  });
});

describe('Scenario: A row shows what the first pass rests on', () => {
  it('keeps every source of a person once, first arrival first', () => {
    const fatima = inbox.rows.find((row) => row.name === 'Fatima Al Hammadi');
    expect(fatima).toMatchObject({ sources: ['linkedin', 'referral'], jobTitle: 'QA Automation Engineer', jobs: 1 });
    expect(fatima?.firstPass).toMatchObject({ status: 'done', backed: 3, of: 3, nextStep: 'assess_fully' });
  });

  it('shows a person in two jobs once, under their stronger first pass, counting both jobs', () => {
    const youssef = inbox.rows.filter((row) => row.name === 'Youssef Aziz');
    expect(youssef).toEqual([
      expect.objectContaining({ jobTitle: 'Senior AI Engineer', jobs: 2, sources: ['linkedin'] }),
    ]);
  });
});

describe('Scenario: Strongest first, nobody rejected', () => {
  // SAFETY: mutation check: sorted `stronger` by backed ascending -> this test failed
  it('orders the first passes by must-haves backed, highest first, and keeps everyone', () => {
    expect(names('everyone').slice(1)).toEqual([
      'Fatima Al Hammadi',
      'Mark Reyes',
      'Anna Schmidt',
      'Youssef Aziz',
      'Paolo Garcia',
    ]);
  });

  // AIV-P2-164: the Inbox is a to-do list; a CV not assessed yet never pages below the first passes.
  // mutation check: sorted the rows by `stronger` instead of `inboxOrder` -> this test failed (Sneha last)
  it('lists someone not assessed yet first, above every first pass', () => {
    expect(names('everyone')[0]).toBe('Sneha Iyer');
    expect(inbox.rows[0]?.firstPass).toEqual({ status: 'pending' });
  });

  it('breaks a tie by the latest arrival', () => {
    // Mark (16 Nov) and Anna (15 Nov) both have 2 of 3.
    expect(names('everyone').indexOf('Mark Reyes')).toBeLessThan(names('everyone').indexOf('Anna Schmidt'));
  });

  it('pages 10 at a time', () => expect(PAGE_SIZE).toBe(10));
});

describe('Scenario: Empty inbox', () => {
  it('has no rows and no arrivals', () => {
    expect(toInbox([{ ...QA, applications: [] }], worthYourTime)).toEqual({
      rows: [],
      worth: [],
      jobs: [{ id: QA.id, title: QA.title }],
    });
  });
});

describe('parseView', () => {
  it('accepts a known view and turns anything else into Everyone', () => {
    expect(parseView('needsEvidence')).toBe('needsEvidence');
    expect(parseView('"><script>')).toBe('everyone');
    expect(parseView(null)).toBe('everyone');
  });
});

// AIV-P1-022: flags for several jobs and already submitted.
describe('Scenario: Best fit only among jobs with an approved rubric', () => {
  // SAFETY: mutation check: ranked `awaiting_rubric` like `pending` (-1) in `rank` -> this test failed (draft job shown)
  it('shows a person under a job with an approved guide, even when a draft-guide job has the later arrival', () => {
    const draft: InboxJob = {
      id: 'j-design',
      title: 'Senior Product Designer',
      applications: [application('p-sneha', 'Sneha Iyer', [['linkedin', day(17)]])],
      firstPasses: { status: 'awaiting_rubric' },
    };
    const sneha = toInbox([AI, draft], worthYourTime).rows.find((row) => row.name === 'Sneha Iyer');
    expect(sneha).toMatchObject({ jobTitle: 'Senior AI Engineer', jobs: 2, firstPass: { status: 'pending' } });
  });
});

describe('Scenario: Already submitted', () => {
  // SAFETY: mutation check: removed the `check_before_acting` override -> this test failed (Assess fully)
  it('flags the latest submission and makes the next step Check before acting, on any of their jobs', () => {
    const elsewhere: InboxJob = {
      id: 'j-pm',
      title: 'Senior Product Manager, Payments',
      applications: [application('p-fatima', 'Fatima Al Hammadi', [['email', day(16)]], day(5))],
      firstPasses: ready(),
    };
    const late = { ...QA, applications: QA.applications.map((a) => ({ ...a, submittedToClientAt: day(2) })) };
    const fatima = toInbox([late, elsewhere], worthYourTime).rows.find((r) => r.name === 'Fatima Al Hammadi');
    expect(fatima).toMatchObject({
      jobTitle: 'QA Automation Engineer',
      submittedAt: day(5),
      firstPass: { status: 'done', nextStep: 'check_before_acting' },
    });
    expect(inbox.rows.find((row) => row.name === 'Mark Reyes')?.submittedAt).toBeNull();
  });
});

const cv = (h: string) => h.repeat(64);
// Youssef's applications, one job per list of arrivals.
const jobsWith = (...arrivals: [Source, Date, cvHash?: string][][]): InboxJob[] =>
  arrivals.map((a, i) => ({
    id: `j-${i}`,
    title: `Job ${i}`,
    applications: [application('p-youssef', 'Youssef Aziz', a)],
    firstPasses: ready(pass('p-youssef', 0, 'request_evidence')),
  }));
const sameCv = (jobs: InboxJob[]) => toInbox(jobs, worthYourTime).rows[0]?.sameCv;

describe('Scenario: Same CV to five roles', () => {
  // SAFETY: mutation check: dropped the one-hash check in `sameCv` -> "is not the same CV for one job, ..." failed
  it('is the same CV when every one of several applications came with one and the same CV', () => {
    const five = [12, 13, 14, 15, 16].map((d) => [['linkedin', day(d), cv('a')]] as [Source, Date, string][]);
    expect(sameCv(jobsWith(...five))).toBe(true);
    // A later arrival without a CV (a link the recruiter added) does not change that.
    expect(
      sameCv(
        jobsWith(
          [
            ['linkedin', day(12), cv('a')],
            ['recruiter', day(13)],
          ],
          [['email', day(14), cv('a')]],
        ),
      ),
    ).toBe(true);
  });

  it('is not the same CV for one job, a different CV on one job, or an application with no CV', () => {
    expect(sameCv(jobsWith([['linkedin', day(12), cv('a')]]))).toBe(false);
    expect(sameCv(jobsWith([['linkedin', day(12), cv('a')]], [['linkedin', day(13), cv('b')]]))).toBe(false);
    expect(sameCv(jobsWith([['linkedin', day(12), cv('a')]], [['spreadsheet', day(13)]]))).toBe(false);
  });
});

describe('AIV-P3-018: the source filter', () => {
  const people = [
    { personId: 'a', sources: ['linkedin'] },
    { personId: 'b', sources: ['careers_page'] },
    { personId: 'c', sources: ['careers_page', 'linkedin'] },
  ] as InboxRow[];
  it('keeps everyone who arrived by the source, loses nobody for no source, and never reorders', () => {
    expect(rowsFromSource(people, 'linkedin').map((r) => r.personId)).toEqual(['a', 'c']);
    expect(rowsFromSource(people, 'careers_page').map((r) => r.personId)).toEqual(['b', 'c']);
    expect(rowsFromSource(people, null)).toBe(people);
    expect(sourcesIn({ rows: people, worth: [] })).toEqual(['linkedin', 'careers_page']);
  });
});

const mentions = (mentioned: number) => ({
  status: 'mentions' as const,
  mustHaves: [0, 1].map((i) => ({ name: `m${i}`, mention: i < mentioned ? 'mentioned' : 'not_mentioned' }) as const),
});

// AIV-P2-159: unassessed people order by the must-haves their CV mentions, then newest; nobody is hidden.
describe('CV mentions order the unassessed', () => {
  const job: InboxJob = {
    id: 'j-qa',
    title: 'QA Automation Engineer',
    applications: [
      application('p-youssef', 'Youssef Aziz', [['linkedin', day(16, 9)]]),
      application('p-sneha', 'Sneha Iyer', [['linkedin', day(14)]]),
      application('p-mark', 'Mark Reyes', [['linkedin', day(15)]]),
      application('p-fatima', 'Fatima Al Hammadi', [['linkedin', day(13)]]),
    ],
    firstPasses: ready(pass('p-fatima', 0, 'request_evidence')),
    cv: new Map([
      ['p-youssef', mentions(0)],
      ['p-sneha', mentions(2)],
      ['p-mark', mentions(2)],
      ['p-fatima', mentions(2)],
    ]),
  };

  it('lists the unassessed first, by mentions then newest, then the assessed row as it is, and everyone', () => {
    const { rows } = toInbox([job], worthYourTime);
    expect(rows.map((r) => r.personId)).toEqual(['p-mark', 'p-sneha', 'p-youssef', 'p-fatima']);
    expect(rows.at(-1)?.cv).toBeUndefined();
  });
});
