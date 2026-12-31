import { describe, expect, it } from 'vitest';
import { daysBefore, leftOf, noticeFor, pathOf, SUBJECTS, subjectsFor, type Happened } from './inbox.ts';

const jobId = 'job-1';
const sara = 'candidate-sara';

describe('an approved guide on a job with CVs (AIV-P1-786)', () => {
  it('is good to know and opens the candidates, never the page that adds CVs', () => {
    expect(noticeFor({ event: 'guide_approved', jobId: 'job-1', hasCvs: true }).kind).toBe('good_to_know');
    expect(noticeFor({ event: 'guide_approved', jobId: 'job-1' }).kind).toBeUndefined();
    const place = { subject: 'guide_approved', jobId: 'job-1', candidateId: null, refId: 'job-1' } as const;
    expect(pathOf({ ...place, kind: 'good_to_know' })).toBe('/app/jobs/job-1/candidates');
    expect(pathOf({ ...place, kind: 'needs_you' })).toBe('/app/jobs/job-1/import');
  });
});

describe('notification rules (AIV-P2-179)', () => {
  it.each<[Happened, string, object, string, string]>([
    [
      { event: 'proof_sent', jobId, candidateId: sara, askedBy: 'layla' },
      'proof_answered',
      { type: 'recruiter', userId: 'layla' },
      'needs_you',
      'proof_answered:job-1',
    ],
    [
      { event: 'guide_sent', jobId },
      'guide_to_approve',
      { type: 'hiring_owner' },
      'needs_you',
      'guide_to_approve:job-1',
    ],
    [{ event: 'guide_approved', jobId }, 'guide_approved', { type: 'recruiters' }, 'needs_you', 'guide_approved:job-1'],
    [
      { event: 'cv_arrived', jobId, candidateId: sara },
      'cv_received',
      { type: 'recruiters' },
      'good_to_know',
      'cv_received:job-1',
    ],
    [
      {
        event: 'scorecard_due',
        jobId,
        candidateId: sara,
        interviewId: 'i1',
        interviewer: 'layla',
        scheduledAt: new Date(0),
      },
      'scorecard_due',
      { type: 'member', userId: 'layla' },
      'needs_you',
      'scorecard_due:i1:0',
    ],
    [
      { event: 'interview_booked', jobId, candidateId: sara, interviewId: 'i1', interviewer: 'layla' },
      'interview_booked',
      { type: 'member', userId: 'layla' },
      'good_to_know',
      'interview_booked:job-1',
    ],
    [
      { event: 'email_returned', jobId, candidateId: sara, sentBy: 'layla', onDesk: true },
      'email_not_delivered',
      { type: 'recruiter', userId: 'layla' },
      'needs_you',
      'email_not_delivered:job-1',
    ],
    [
      { event: 'email_returned', jobId, candidateId: sara, sentBy: null, onDesk: false },
      'candidate_email_not_delivered',
      { type: 'recruiters' },
      'needs_you',
      'candidate_email_not_delivered:job-1',
    ],
  ])('%o is %s', (happened, subject, to, kind, groupKey) => {
    const notice = noticeFor(happened);
    expect(notice).toMatchObject({ subject, to, groupKey, jobId });
    expect(SUBJECTS[notice.subject].kind).toBe(kind);
  });

  it('a hiring owner and an interviewer never read recruiter-only subjects', () => {
    expect(subjectsFor('interviewer')).not.toContain('cv_received');
    expect(subjectsFor('hiring_owner')).toContain('guide_to_approve');
    expect(subjectsFor('hiring_owner')).not.toContain('proof_answered');
  });

  it('a hand-over request needs the asked admin, and only the owner and admins ever read one (AIV-P2-233)', () => {
    expect(SUBJECTS.owner_hand_over).toEqual({ kind: 'needs_you', roles: ['owner', 'admin'] });
    for (const role of ['recruiter', 'hiring_owner', 'interviewer'] as const)
      expect(subjectsFor(role)).not.toContain('owner_hand_over');
    expect(pathOf({ subject: 'owner_hand_over', jobId: null, candidateId: null, refId: 'w1' })).toBe(
      '/app/settings/members/roles',
    );
  });

  it('says how much of its key still waits, and only for a subject that was checked', () => {
    const row = { subject: 'scorecard_due' as const, jobId, refId: 'i1' };
    expect(leftOf(row, { scorecard_due: new Map([['i1', 1]]) })).toBe(1);
    expect(leftOf(row, { scorecard_due: new Map() })).toBe(0);
    expect(leftOf(row, {})).toBe(null);
  });

  it('counts days back from the injected clock', () => {
    expect(daysBefore(new Date('2026-11-20T10:00:00Z'), 90).toISOString()).toBe('2026-08-22T10:00:00.000Z');
  });
});
