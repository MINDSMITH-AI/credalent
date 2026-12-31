import { describe, expect, it } from 'vitest';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { countProgress, getJobProgressResult } from './progress.ts';

// AIV-P1-246: the counting rules behind get_job_progress and the ranking’s "still being assessed" line.
type Status = 'pending' | 'waiting' | 'parsed' | 'needs_name' | 'unreadable' | 'refused' | 'failed';
/** `n` scored results. */
const done = (n: number) => Array.from({ length: n }, (_, i) => ({ candidateId: `r${i}`, notYetScored: false }));
const cv = (status: Status | null, mappingFailed: 'failed' | 'refused' | null = null) => ({
  cv: status && { sourceId: 's', fileId: 'f', status },
  mappingFailed,
});

const unreadableCv = (candidateId: string) => ({ candidateId, ...cv('unreadable') });

describe('countProgress', () => {
  it('pending and waiting are being read; waiting is also its own count', () => {
    const p = countProgress(3, [cv('pending'), cv('waiting'), cv('parsed')], done(1), 0);
    expect(p).toMatchObject({ beingRead: 2, waiting: 1, stillAssessing: 2 });
  });

  it('a mapping that failed for good counts as failed, whatever the CV parse said, and once', () => {
    const p = countProgress(3, [cv('parsed', 'failed'), cv('failed'), cv('unreadable', 'refused')], done(0), 0);
    expect(p).toMatchObject({ failed: 3, unreadable: 0, beingRead: 0, stillAssessing: 0 });
  });

  it('a CV with no name is counted apart, never as unreadable or being assessed (AIV-P2-251)', () => {
    expect(countProgress(2, [cv('needs_name'), cv('unreadable')], done(0), 0)).toMatchObject({
      unidentified: 1,
      unreadable: 1,
      stillAssessing: 0,
    });
  });

  it('a CV refused by the content filter is read by a person, as an unreadable one', () => {
    expect(countProgress(2, [cv('refused'), cv('unreadable')], done(0), 0)).toMatchObject({ unreadable: 2 });
  });

  it('an applicant with no CV yet is still being assessed, not being read', () => {
    expect(countProgress(1, [cv(null)], done(0), 0)).toMatchObject({ beingRead: 0, stillAssessing: 1 });
  });

  it('still being assessed is never negative, even when a reassessed candidate is also counted failed', () => {
    expect(countProgress(2, [cv('parsed', 'failed'), cv('parsed')], done(2), 0).stillAssessing).toBe(0);
  });

  // AIV-P2-161. SAFETY: mutation check: dropped `- notAssessed` -> this test failed
  it('a held person is not assessed yet, never still being assessed', () => {
    const held = { candidateId: 'fatima', ...cv('parsed') };
    const p = countProgress(2, [held, cv('parsed')], done(0), 0, new Set(['fatima']));
    expect(p).toMatchObject({ notAssessed: 1, stillAssessing: 1 });
  });

  // AIV-P1-776. SAFETY: mutation check: counted every result and every CV status -> this test failed (assessed 2)
  it('counts a person once: a score wins over a newer unreadable CV, an empty result on one does not', () => {
    const results = [
      { candidateId: 'sara', notYetScored: false },
      { candidateId: 'karim', notYetScored: true },
    ];
    expect(countProgress(2, [unreadableCv('sara'), unreadableCv('karim')], results, 0)).toMatchObject({
      assessed: 1,
      unreadable: 1,
      stillAssessing: 0,
    });
  });

  it('counts an empty result on a stuck read once, as assessed', () => {
    const stuck = {
      candidateId: 'karim',
      cv: { sourceId: 's', fileId: 'f', status: 'failed' as const, stuck: true as const },
      mappingFailed: null,
    };
    expect(countProgress(1, [stuck], [{ candidateId: 'karim', notYetScored: true }], 0)).toMatchObject({
      assessed: 1,
      failed: 0,
    });
  });

  it('passes the received, assessed and pending-read counts through', () => {
    expect(countProgress(12, [], done(9), 3)).toMatchObject({ received: 12, assessed: 9, evidenceStillCollecting: 3 });
  });
});

describe('the progress sentence', () => {
  it('names the waiting ones as part of those still being assessed, never more of them', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    // 3 waiting, but a reassessment counts one of them assessed too: 2 still being assessed.
    const p = countProgress(4, [cv('waiting'), cv('waiting'), cv('waiting'), cv('parsed')], done(2), 0);
    expect(getJobProgressResult(t, 'https://app.credalent.example/app/jobs/j', p).summary).toBe(
      '4 CVs received: 2 assessed, 2 still being assessed (2 waiting for tomorrow’s AI allowance).',
    );
  });
});
