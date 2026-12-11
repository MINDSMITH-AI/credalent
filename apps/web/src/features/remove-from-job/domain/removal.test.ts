import { describe, expect, it } from 'vitest';
import { jobsOf, reasonComplete, removable, removeSchema } from './removal.ts';

// AIV-P1-465: the reason rule, who may be removed, and the input caps. Synthetic opaque ids only.
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));
const t = (jobTitle: string) => ({ applicationId: id(1), candidateId: id(2), jobId: id(3), jobTitle, name: null });

describe('Remove from job: domain', () => {
  it('Confirm needs a reason, and "Other" needs its text', () => {
    expect(reasonComplete(null, '')).toBe(false);
    expect(reasonComplete('wrong_cv', '')).toBe(true);
    expect(reasonComplete('other', '   ')).toBe(false);
    expect(reasonComplete('other', 'Uploaded to the wrong job by me')).toBe(true);
  });

  // SAFETY: mutation check: dropped `&& !row.inPack` from removable -> this test failed (a pack member was removable)
  it('only an application before interview and in no pack is offered "Remove from job"', () => {
    for (const stage of ['new', 'first_pass_done', 'assessing']) expect(removable({ stage })).toBe(true);
    for (const stage of ['interview', 'round2_shortlist', 'not_advanced', 'in_pool', 'withdrawn', 'removed'])
      expect(removable({ stage })).toBe(false);
    expect(removable({ stage: 'assessing', inPack: true })).toBe(false);
  });

  it('takes up to 50 applications, a listed reason, and a note of at most 500 characters', () => {
    expect(removeSchema.safeParse({ applicationIds: ids(50), reason: 'not_suitable' }).success).toBe(true);
    expect(removeSchema.safeParse({ applicationIds: ids(51), reason: 'not_suitable' }).success).toBe(false);
    expect(removeSchema.safeParse({ applicationIds: ids(1), reason: 'low_score' }).success).toBe(false);
    expect(removeSchema.safeParse({ applicationIds: ids(1), reason: 'other', note: 'x'.repeat(501) }).success).toBe(
      false,
    );
  });

  it('names the job once, or each job a mixed Inbox selection is on', () => {
    expect(jobsOf([t('Senior AI Engineer'), t('Senior AI Engineer')])).toBe('Senior AI Engineer');
    expect(jobsOf([t('Senior AI Engineer'), t('QA Automation Engineer')])).toBe(
      'Senior AI Engineer, QA Automation Engineer',
    );
  });
});
