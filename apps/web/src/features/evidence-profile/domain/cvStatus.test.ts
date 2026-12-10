import { describe, expect, it } from 'vitest';
import { cvView, IN_PROGRESS } from './cvStatus.ts';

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
        cvView({ candidateId: 'p1', cv: parsed, mappingFailed: 'refused', cvReceived: false }, JOB, mayRetry),
      ).toEqual({
        state: 'notAssessedRefused',
        retry: null,
      });
    },
  );

  it('wins over the parse status, as a failed mapping does', () => {
    expect(cvView({ candidateId: 'p1', cv: null, mappingFailed: 'refused', cvReceived: false }, JOB, true).state).toBe(
      'notAssessedRefused',
    );
  });

  it('leaves a failed mapping "could not assess", with its retry for a member who may retry', () => {
    expect(cvView({ candidateId: 'p1', cv: parsed, mappingFailed: 'failed', cvReceived: false }, JOB, true)).toEqual({
      state: 'couldNotAssess',
      retry: { kind: 'mapping', candidateId: 'p1', jobId: 'job-1' },
    });
    expect(
      cvView({ candidateId: 'p1', cv: parsed, mappingFailed: 'failed', cvReceived: false }, JOB, false).retry,
    ).toBeNull();
  });
});

describe('cvView: a CV that arrived (AIV-P1-317)', () => {
  // SAFETY: mutation check: dropped the `cvReceived` branch -> "reads received" failed; `received` made to offer the mapping retry -> same test failed
  it('reads received, with no retry, when the arrival carried a file and no CV source exists yet', () => {
    expect(cvView({ candidateId: 'p1', cv: null, mappingFailed: null, cvReceived: true }, JOB, true)).toEqual({
      state: 'received',
      retry: null,
    });
    expect(IN_PROGRESS).toContain('received');
  });

  // SAFETY: mutation check: `received` for every no-CV row -> "still reads noCv when no file arrived" failed
  it('still reads noCv when no file arrived', () => {
    expect(cvView({ candidateId: 'p1', cv: null, mappingFailed: null, cvReceived: false }, JOB, true).state).toBe(
      'noCv',
    );
  });

  it.each([
    ['failed', 'couldNotAssess'],
    ['refused', 'notAssessedRefused'],
  ] as const)('lets a %s mapping win over received', (mappingFailed, state) => {
    expect(cvView({ candidateId: 'p1', cv: null, mappingFailed, cvReceived: true }, JOB, true).state).toBe(state);
  });

  it.each([
    ['pending', 'reading'],
    ['waiting', 'waiting'],
    ['parsed', 'assessing'],
    ['unreadable', 'unreadable'],
    ['failed', 'failed'],
  ] as const)('follows the CV source once it exists: %s reads %s, not received', (status, state) => {
    expect(
      cvView(
        { candidateId: 'p1', cv: { sourceId: 's1', fileId: null, status }, mappingFailed: null, cvReceived: true },
        JOB,
        true,
      ).state,
    ).toBe(state);
  });
});
