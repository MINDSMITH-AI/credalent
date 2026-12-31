import type { InterviewStatus } from '@credalent/interviews';
import type { Job, JobHeader, RubricVersion } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import {
  allSharedDecided,
  calibrationProgress,
  currentStep,
  jobHeaderView,
  jobSteps,
  latestRound,
  parseJobPage,
  type JobFacts,
  interviewCounts,
} from './jobHeader.ts';

const job = { id: 'j1', title: 'Senior AI Engineer', team: 'Engineering', location: 'DIFC, Dubai' } as Job;
const version = (n: number, status: RubricVersion['status']) => ({ version: n, status }) as RubricVersion;
const header = (more: Partial<JobHeader>): JobHeader => ({
  job,
  approved: null,
  latest: null,
  publicSlug: null,
  ...more,
});
const none: Omit<JobFacts, 'approved'> = {
  imported: 0,
  assessed: 0,
  backed: 0,
  round: null,
  packReady: false,
  decided: false,
};
const NOW = new Date('2026-11-20T09:00:00.000Z');
const view = (h: JobHeader, facts: Partial<JobFacts> = {}, client: string | null = null) =>
  jobHeaderView(h, null, null, client, { ...none, ...facts }, null, NOW);
/** The count per step. */
const steps = (h: JobHeader, assessed = 0, imported = 0) =>
  Object.fromEntries(view(h, { assessed, imported }).stages.map((s) => [s.page, s.count]));
const doneSteps = (v: ReturnType<typeof view>) => v.stages.filter((s) => s.state === 'done').map((s) => s.page);

describe('Job header steps (AIV-P1-011, AIV-P1-100, AIV-P1-255)', () => {
  it('Senior AI Engineer, version 2 approved, 212 imported and 64 assessed: the steps in order with their counts (Calibrate is off the bar)', () => {
    const v = jobHeaderView(
      header({ approved: version(2, 'approved'), latest: version(2, 'approved') }),
      'Head of Engineering',
      null,
      null,
      { ...none, assessed: 64, backed: 64, imported: 212 },
      null,
      NOW,
    );
    expect(v).toMatchObject({ hiringOwner: 'Head of Engineering', assessed: 64, rubric: { approved: true } });
    // Only Candidates, Evidence and Interviews carry a count; the scoring guide's version is the header chip's.
    expect(v.stages.map((s) => [s.page, s.count, s.state])).toEqual([
      ['rubric', 0, 'done'],
      ['import', 212, 'done'],
      ['evidence', 64, 'done'],
      // Ranking is a view: its count is the people ranked, and it is Now, never Done.
      ['candidates', 64, 'current'],
      ['interviews', 0, 'notStarted'],
      ['pack', 0, 'notStarted'],
    ]);
  });

  // The Gherkin "Stage lines before and while candidates arrive".
  it.each([
    ['a draft rubric and no applications', null, 0, 0],
    ['a draft rubric, 3 applications', null, 3, 0],
    ['approved, 3 applications, 0 scored', 1, 3, 0],
    ['approved, 40 applications, 6 scored', 1, 40, 6],
  ] as const)('%s', (_, approvedVersion, imported, assessed) => {
    const h = approvedVersion
      ? header({ approved: version(approvedVersion, 'approved') })
      : header({ latest: version(1, 'draft') });
    // People can be brought in before approval; nothing is assessed or ranked until then.
    expect(steps(h, assessed, imported)).toEqual({
      rubric: 0,
      import: imported,
      evidence: assessed,
      candidates: assessed,
      interviews: 0,
      pack: 0,
    });
  });

  it('an approved version stays in force while a newer one waits for approval: nothing is held back', () => {
    const h = header({ approved: version(2, 'approved'), latest: version(3, 'awaiting_approval') });
    expect(steps(h)).toMatchObject({ evidence: 0, candidates: 0 });
    expect(view(h).rubric).toEqual({ approved: true, latest: 'awaiting_approval' });
  });

  it('a draft rubric: the scoring guide is Now, Add CVs and Interviews are open, the rest locked', () => {
    const v = view(header({ latest: version(1, 'draft') }));
    expect(v.rubric).toEqual({ approved: false, latest: 'draft' });
    expect(v.stages.map((s) => s.state)).toEqual(['current', 'open', 'locked', 'locked', 'open', 'locked']);
  });

  it('people assessed before the scoring guide lost its approval are not counted, nor tick anything', () => {
    expect(steps(header({ latest: version(1, 'draft') }), 3, 3).evidence).toEqual(0);
    expect(doneSteps(view(header({ latest: version(1, 'draft') }), { assessed: 3, imported: 3 }))).toEqual([]);
  });

  it("the Interviews step is named after the latest round and counts that round's submitted scorecards", () => {
    const v = view(header({ approved: version(1, 'approved') }), {
      round: { n: 1, name: 'Round 1', submitted: 1, done: true },
    });
    expect(v.stages[4]).toEqual({
      page: 'interviews',
      count: 1,
      state: 'done',
      round: { n: 1, name: 'Round 1' },
    });
  });

  it('AIV-P1-165: an agency job carries its client for "Client: Falcon Pay"; in-house there is none', () => {
    expect(view(header({}), {}, 'Falcon Pay').client).toBe('Falcon Pay');
    expect(view(header({})).client).toBeNull();
  });

  it('only the stage segments are a current page', () => {
    expect(parseJobPage('import')).toBe('import');
    expect(parseJobPage('rubric')).toBe('rubric');
    expect(parseJobPage('evidence')).toBe('evidence');
    expect(parseJobPage('calibrate')).toBe('calibrate');
    // The job description is linked from the rubric page (AIV-P1-100).
    expect(parseJobPage('description')).toBe('rubric');
    // A pack's own page sits under the Decision stage (AIV-P2-010).
    expect(parseJobPage('packs')).toBe('pack');
    // An evidence request's preview sits under Evidence (AIV-P1-172, AIV-P1-100).
    expect(parseJobPage('requests')).toBe('evidence');
    expect(parseJobPage('settings')).toBeNull();
    expect(parseJobPage('constructor')).toBeNull();
    expect(parseJobPage(null)).toBeNull();
  });
});

const facts = (more: Partial<JobFacts>): JobFacts => ({ ...none, approved: true, ...more });
const round1 = (done: boolean) => ({ n: 1, name: 'Round 1', submitted: 1, done });
const interview = (round: number, status: string) => ({
  applicationId: 'huda',
  round,
  roundName: `Round ${round}`,
  status,
});

// AIV-P1-279: "The stepper follows the job"; AIV-P1-479: locked before approval, Done only when done, one "Now".
const states = (more: Partial<JobFacts>) => jobSteps(facts(more));
describe('jobSteps', () => {
  const unbacked = { imported: 20, assessed: 20 };
  const backed = { ...unbacked, backed: 20 };
  const some = { ...unbacked, backed: 5 };
  it.each([
    ['a draft rubric', { approved: false }, ['current', 'open', 'locked', 'locked', 'locked', 'open', 'locked']],
    // People assessed before the guide lost its approval change nothing.
    [
      'a draft rubric and 20 people in',
      { approved: false, ...some },
      ['current', 'open', 'locked', 'locked', 'locked', 'open', 'locked'],
    ],
    [
      'its rubric approved and no candidates',
      {},
      ['done', 'current', 'notStarted', 'notStarted', 'notStarted', 'notStarted', 'notStarted'],
    ],
    [
      'candidates in, none assessed',
      { imported: 20 },
      ['done', 'done', 'current', 'notStarted', 'notStarted', 'notStarted', 'notStarted'],
    ],
    // "Evidence is not Done while nothing is backed".
    [
      '20 assessed, none backed',
      unbacked,
      ['done', 'done', 'current', 'inProgress', 'notStarted', 'notStarted', 'notStarted'],
    ],
    [
      '20 assessed, 5 backed',
      some,
      ['done', 'done', 'current', 'inProgress', 'notStarted', 'notStarted', 'notStarted'],
    ],
    // Ranking is a view: Now once the evidence is in, never Done.
    ['20 assessed, all backed', backed, ['done', 'done', 'done', 'current', 'notStarted', 'notStarted', 'notStarted']],
    [
      "Round 1's scorecard to come",
      { ...unbacked, round: round1(false) },
      ['done', 'done', 'inProgress', 'inProgress', 'notStarted', 'current', 'notStarted'],
    ],
    [
      "Round 1's scorecard to come and a pack shared",
      { ...backed, round: round1(false), packReady: true },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'current', 'inProgress'],
    ],
    [
      "Round 1's only scorecard submitted",
      { ...backed, round: round1(true) },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'done', 'current'],
    ],
    [
      'a pack shared and no interview',
      { ...backed, packReady: true },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'notStarted', 'current'],
    ],
    // "Decision is Done only when every shared candidate has a decision": `decided` is that fact (loadJobFacts).
    [
      'decisions recorded and no interview',
      { ...backed, decided: true },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'notStarted', 'done'],
    ],
    [
      'decisions recorded after Round 1',
      { ...backed, round: round1(true), decided: true },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'done', 'done'],
    ],
    [
      'Round 2 planned after a decision',
      { ...backed, round: { ...round1(false), n: 2 }, decided: true },
      ['done', 'done', 'done', 'inProgress', 'notStarted', 'current', 'done'],
    ],
  ] as const)('the job has %s', (_, more, expected) => {
    expect(Object.values(states(more))).toEqual(expected);
  });

  // "Exactly one tab is Now" (none once everything is done) and "never Done" for Ranking, over every case above.
  it.each([
    [{ approved: false }],
    [{}],
    [unbacked],
    [backed],
    [{ ...backed, round: round1(false), packReady: true }],
    [{ ...backed, round: round1(true), decided: true }],
    [{ ...backed, decided: true }],
  ] as const)('at most one step is Now, and Ranking is never Done: %j', (more) => {
    const found = states(more);
    expect(Object.values(found).filter((state) => state === 'current').length).toBeLessThanOrEqual(1);
    expect(found.candidates).not.toBe('done');
    expect(found.calibrate).not.toBe('done');
    expect(found.calibrate).not.toBe('current');
  });

  it('a decided job with nothing in the way has no step Now', () => {
    expect(Object.values(states({ ...backed, decided: true }))).not.toContain('current');
  });

  // AIV-P1-283: the Jobs list's stage.
  it('currentStep: the Now step, null when none is', () => {
    expect(currentStep(facts({}))).toBe('import');
    expect(currentStep(facts({ ...backed, round: round1(false), packReady: true }))).toBe('interviews');
    expect(currentStep(facts({ ...backed, round: round1(true), decided: true }))).toBeNull();
  });
});

// AIV-P1-479 "Decision is Done only when every shared candidate has a decision".
describe('allSharedDecided', () => {
  it.each([
    [[], false],
    [['draft'], false],
    [['ready'], false],
    [['decided'], true],
    [['decided', 'ready'], false],
    [['decided', 'draft'], true],
  ] as const)('packs %j: %s', (statuses, expected) => {
    expect(allSharedDecided(statuses.map((status) => ({ status })))).toBe(expected);
  });
});

describe('latestRound', () => {
  const [r1, r1open, r2] = [interview(1, 'completed'), interview(1, 'scheduled'), interview(2, 'to_schedule')];
  it.each([
    ['no interviews', [], null],
    ["Round 1's only scorecard submitted", [r1], { n: 1, name: 'Round 1', submitted: 1, done: true }],
    ['one of two Round 1 scorecards in', [r1, r1open], { n: 1, name: 'Round 1', submitted: 1, done: false }],
    ['Round 2 planned after Round 1', [r1, r2], { n: 2, name: 'Round 2', submitted: 0, done: false }],
    // AIV-P1-785 (F138): Huda finished Round 2 while Omar still waits for Round 1.
    [
      'someone still waits for Round 1',
      [r1, interview(2, 'completed'), { ...r1open, applicationId: 'omar' }],
      { n: 2, name: 'Round 2', submitted: 1, done: false },
    ],
    [
      'only an earlier scorecard of someone already further is out',
      [r1open, interview(2, 'completed')],
      { n: 2, name: 'Round 2', submitted: 1, done: true },
    ],
  ] as const)('%s', (_, interviews, round) => {
    expect(latestRound(interviews)).toEqual(round);
  });
});

const started = (people: { userId: string; agreed: number; recorded: number }[]) =>
  ({ status: 'started', candidateIds: ['a', 'b', 'c', 'd', 'e', 'f'], people }) as unknown as Parameters<
    typeof calibrationProgress
  >[0];

// AIV-P2-071: "Calibration is optional": the step line reads "Optional" until the member records a view.
describe('calibrationProgress', () => {
  it('is null before the member records a view, and for a calibration not started', () => {
    expect(calibrationProgress({ status: 'awaiting_rubric' }, 'u1')).toBeNull();
    expect(calibrationProgress(started([]), 'u1')).toBeNull();
    expect(calibrationProgress(started([{ userId: 'u2', agreed: 5, recorded: 6 }]), 'u1')).toBeNull();
  });

  it("is the member's own agreed count of the six once they recorded one", () => {
    const people = [
      { userId: 'u1', agreed: 4, recorded: 6 },
      { userId: 'u2', agreed: 5, recorded: 6 },
    ];
    expect(calibrationProgress(started(people), 'u1')).toEqual({ agreed: 4, of: 6 });
    expect(calibrationProgress(started([{ userId: 'u1', agreed: 0, recorded: 1 }]), 'u1')).toEqual({
      agreed: 0,
      of: 6,
    });
  });

  it('is never a step to do: Calibrate is not done, current or next, however far the job is', () => {
    const f = { ...facts({ imported: 3, assessed: 3, backed: 3 }) };
    expect(jobSteps(f).calibrate).toBe('notStarted');
    expect(currentStep(f)).toBe('candidates');
  });
});

describe('the Decision step with packs', () => {
  it('is In progress, never Not started, while a shared pack waits beside a decided one', () => {
    const waiting = { ...none, approved: true, imported: 3, assessed: 3, packReady: true };
    expect(jobSteps({ ...waiting, round: { n: 1, name: null, submitted: 0, done: false } }).pack).toBe('inProgress');
  });
});

describe('AIV-P1-711: interview counts', () => {
  const at = new Date('2026-12-22T10:00:00Z');
  const i = (status: InterviewStatus, who = 'me') => ({ status, interviewerUserId: who, scheduledAt: at });
  it('counts only the interviews it is given, so a job the member may not see adds nothing', () => {
    // SAFETY: mutation check: counts read the workspace's interviews instead of the contract's list for the member -> this test failed (another job's interviews were counted)
    expect(interviewCounts([], 'me', false)).toBeNull();
    expect(
      interviewCounts(
        [i('to_schedule'), i('scheduled'), i('scheduled'), i('scorecard_due'), i('scorecard_due', 'x')],
        'me',
        false,
      ),
    ).toEqual({ toSchedule: 1, upcoming: 2, scorecardsDue: 2, scorecardsToFill: 1 });
  });

  it("someone else's overdue scorecard is counted for anyone who sees it, and is to fill in only for an admin", () => {
    const others = [i('scorecard_due', 'x')];
    expect(interviewCounts(others, 'me', false)).toMatchObject({ scorecardsDue: 1, scorecardsToFill: 0 });
    expect(interviewCounts(others, 'me', true)).toMatchObject({ scorecardsDue: 1, scorecardsToFill: 1 });
  });
});
