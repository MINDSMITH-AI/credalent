import { describe, expect, it } from 'vitest';
import { cvView, inProgressCv, notReadCv, IN_PROGRESS, readTally, assessedResults } from './cvStatus.ts';

// AIV-P1-167: a mapping the content filter refused has its own state and never a retry.
const JOB = { jobId: 'job-1', rubricApproved: true };
const parsed = { sourceId: 's1', fileId: null, status: 'parsed' as const };

describe('cvView: a refused mapping', () => {
  // SAFETY: mutation check: offered the mapping retry for notAssessedRefused (`state === 'couldNotAssess' ||
  // state === 'notAssessedRefused'`) -> this test failed (retry was the mapping target)
  it.each([true, false])(
    'is notAssessedRefused with no retry, whether or not the member may retry (%s)',
    (mayRetry) => {
      expect(
        cvView(
          { candidateId: 'p1', cv: parsed, mappingFailed: 'refused', nothingFound: false, cvReceived: false },
          JOB,
          mayRetry,
        ),
      ).toEqual({
        state: 'notAssessedRefused',
        retry: null,
      });
    },
  );

  it('wins over the parse status, as a failed mapping does', () => {
    expect(
      cvView(
        { candidateId: 'p1', cv: null, mappingFailed: 'refused', nothingFound: false, cvReceived: false },
        JOB,
        true,
      ).state,
    ).toBe('notAssessedRefused');
  });

  it('leaves a failed mapping "could not assess", with its retry for a member who may retry', () => {
    expect(
      cvView(
        { candidateId: 'p1', cv: parsed, mappingFailed: 'failed', nothingFound: false, cvReceived: false },
        JOB,
        true,
      ),
    ).toEqual({
      state: 'couldNotAssess',
      retry: { kind: 'mapping', candidateId: 'p1', jobId: 'job-1' },
    });
    expect(
      cvView(
        { candidateId: 'p1', cv: parsed, mappingFailed: 'failed', nothingFound: false, cvReceived: false },
        JOB,
        false,
      ).retry,
    ).toBeNull();
  });
});

describe('cvView: a CV that arrived (AIV-P1-317)', () => {
  // SAFETY: mutation check: dropped the `cvReceived` branch -> "reads received" failed; `received` made to offer the mapping retry -> same test failed
  it('reads received, with no retry, when the arrival carried a file and no CV source exists yet', () => {
    expect(
      cvView({ candidateId: 'p1', cv: null, mappingFailed: null, nothingFound: false, cvReceived: true }, JOB, true),
    ).toEqual({
      state: 'received',
      retry: null,
    });
    expect(IN_PROGRESS).toContain('received');
  });

  // SAFETY: mutation check: `received` for every no-CV row -> "still reads noCv when no file arrived" failed
  it('still reads noCv when no file arrived', () => {
    expect(
      cvView({ candidateId: 'p1', cv: null, mappingFailed: null, nothingFound: false, cvReceived: false }, JOB, true)
        .state,
    ).toBe('noCv');
  });

  it.each([
    ['failed', 'couldNotAssess'],
    ['refused', 'notAssessedRefused'],
  ] as const)('lets a %s mapping win over received', (mappingFailed, state) => {
    expect(
      cvView({ candidateId: 'p1', cv: null, mappingFailed, nothingFound: false, cvReceived: true }, JOB, true).state,
    ).toBe(state);
  });

  it.each([
    ['pending', 'reading'],
    ['waiting', 'waiting'],
    ['parsed', 'assessing'],
    ['read', 'assessing'],
    ['needs_name', 'needs_name'],
    ['unreadable', 'unreadable'],
    ['failed', 'failed'],
  ] as const)('follows the CV source once it exists: %s reads %s, not received', (status, state) => {
    expect(
      cvView(
        {
          candidateId: 'p1',
          cv: { sourceId: 's1', fileId: null, status },
          mappingFailed: null,
          nothingFound: false,
          cvReceived: true,
        },
        JOB,
        true,
      ).state,
    ).toBe(state);
  });
});

const view = (status: 'parsed' | 'unreadable', nothingFound: boolean, mayRetry = true) =>
  cvView(
    { candidateId: 'p1', cv: { ...parsed, status }, mappingFailed: null, nothingFound, cvReceived: true },
    JOB,
    mayRetry,
  );

// AIV-P1-468: a CV read with nothing found, or one with no text, says so and offers "Re-assess"; the job's read line
// counts only CVs with a result.
describe('Feature: Stored CV claims reach the page, and an unread CV says so (AIV-P1-468)', () => {
  // SAFETY: mutation check: dropped the `nothingFound ? 'nothingFound'` branch -> this test failed (it read "assessing")
  it('Scenario: A CV that was read but gave nothing says so, with Re-assess', () => {
    expect(view('parsed', true)).toEqual({
      state: 'nothingFound',
      retry: { kind: 'reassess', candidateId: 'p1', jobId: 'job-1' },
    });
    expect(view('parsed', false).state).toBe('assessing');
    // A member who may not act sees the state with nothing to press.
    expect(view('parsed', true, false)).toEqual({ state: 'nothingFound', retry: null });
  });

  it('Scenario: A CV that could not be read offers Re-assess', () => {
    expect(view('unreadable', false)).toEqual({
      state: 'unreadable',
      retry: { kind: 'reassess', candidateId: 'p1', jobId: 'job-1' },
    });
  });

  // AIV-P1-776. SAFETY: mutation check: counted `p.read` without `!gaveNothing(p)` -> this test failed (16 of 16)
  it('reads 15 of 16 when the unreadable CV also has a result citing nothing', () => {
    const read = Array.from({ length: 15 }, () => ({ read: true, cv: null }));
    expect(readTally([...read, { read: true, cv: 'unreadable' }])).toEqual({
      count: 15,
      total: 16,
      unread: 1,
      all: 'no',
    });
  });

  it('Scenario: The job does not claim every CV was read', () => {
    expect(
      readTally([
        { read: true, cv: 'nothingFound' },
        { read: true, cv: undefined },
        { read: true, cv: null },
        { read: false, cv: 'unreadable' },
      ]),
    ).toEqual({ count: 3, total: 4, unread: 1, all: 'no' });
    // A CV still being read is neither read nor unread.
    expect(
      readTally([
        { read: true, cv: null },
        { read: false, cv: 'reading' },
      ]),
    ).toEqual({
      count: 1,
      total: 2,
      unread: 0,
      all: 'no',
    });
    expect(readTally([{ read: true, cv: null }]).all).toBe('yes');
    expect(readTally([]).all).toBe('no');
  });
});

const heldCv = (status: 'read' | 'parsed' | 'pending', mappingFailed: 'budget' | null = null) =>
  cvView(
    {
      candidateId: 'c',
      cv: { sourceId: 's', fileId: null, status, linksNotRead: 0 },
      mappingFailed,
      nothingFound: false,
      cvReceived: true,
      held: true,
    },
    { jobId: 'j', rubricApproved: true },
    true,
  );

// AIV-P2-161. SAFETY: mutation check: dropped `held` from inProgressCv -> this test failed
describe('a held person (only the CV read) is never "being assessed"', () => {
  it.each(['read', 'parsed'] as const)('a %s CV says not assessed yet, offers no retry and never polls', (status) => {
    expect(heldCv(status)).toEqual({ state: 'notAssessed', retry: null, held: true });
    expect(notReadCv(heldCv(status))).toBe(false);
    expect(inProgressCv(heldCv(status))).toBe(false);
    expect(inProgressCv(heldCv('pending'))).toBe(false);
  });

  it('a spent AI budget stays visible with "Try again"', () => {
    expect(heldCv('parsed', 'budget')).toMatchObject({ state: 'budgetUsed', retry: { kind: 'mapping' } });
  });
});

const status = (candidateId: string, read: 'parsed' | 'unreadable', mappingFailed: 'failed' | null = null) => ({
  candidateId,
  cv: { sourceId: 's', fileId: 'f', status: read },
  mappingFailed,
});

describe('AIV-P1-776: who counts as assessed', () => {
  it('leaves out a result citing nothing whose CV could not be read, and keeps a scored one', () => {
    const results = [
      { candidateId: 'sara', notYetScored: false },
      { candidateId: 'omar', notYetScored: true },
      { candidateId: 'karim', notYetScored: true },
    ];
    const statuses = [status('sara', 'unreadable'), status('omar', 'parsed'), status('karim', 'unreadable')];
    expect(assessedResults(results, statuses).map((r) => r.candidateId)).toEqual(['sara', 'omar']);
    // A read still waiting past its limit is "not read yet", never "could not be read" (AIV-P1-705).
    const stuck = [
      {
        candidateId: 'karim',
        cv: { sourceId: 's', fileId: 'f', status: 'failed' as const, stuck: true as const },
        mappingFailed: null,
      },
    ];
    expect(assessedResults(results, stuck)).toHaveLength(3);
  });
});

// QA 1 Jan 2027, R15 (AIV-P1-800).
describe('a CV that gave no name', () => {
  const cv = { sourceId: 's1', fileId: null, status: 'needs_name' as const };
  const nameless = { candidateId: 'p1', cv, mappingFailed: null, nothingFound: false, cvReceived: true };
  // SAFETY: mutation check: `unnamed` ignored -> this test failed (Re-assess offered, which stops at the name again)
  it('offers no "Re-assess" until the person is named, then does', () => {
    expect(cvView({ ...nameless, unnamed: true }, JOB, true)).toEqual({ state: 'needs_name', retry: null });
    expect(cvView({ ...nameless, unnamed: false }, JOB, true)).toEqual({
      state: 'needs_name',
      named: true,
      retry: { kind: 'reassess', candidateId: 'p1', jobId: JOB.jobId },
    });
  });
});
