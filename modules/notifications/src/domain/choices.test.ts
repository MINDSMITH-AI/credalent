import { describe, expect, it } from 'vitest';
import {
  CHOICE_OF,
  CHOICE_SUBJECTS,
  DEFAULT_CHOICES,
  emailsDue,
  memberEmailAt,
  SPOKEN_BY,
  type Choices,
} from './choices.ts';
import { pathOf, SUBJECT_NAMES, type NotificationSubject } from './inbox.ts';
import { nextMorning, quietUntil } from './schedule.ts';

const zone = 'Asia/Dubai';
/** A Gulf wall-clock time; 2026-11-16 is a Monday. */
const at = (day: number, time: string) => new Date(`2026-11-${String(day).padStart(2, '0')}T${time}:00+04:00`);
const each = (choices: Partial<Choices> = {}): Choices => ({ ...DEFAULT_CHOICES, digest: false, ...choices });
const row = (subject: NotificationSubject, updatedAt: Date, kind = 'needs_you' as 'needs_you' | 'act_now') => ({
  subject,
  updatedAt,
  kind,
  ownEmailAt: null as Date | null,
});
const due = (rows: ReturnType<typeof row>[], now: Date, choices = each(), summed = false, timeZone = zone) =>
  emailsDue(rows, choices, now, timeZone, summed).map((group) => group.map((r) => r.subject));

describe('the mapping (AIV-P2-182)', () => {
  it('maps every notification subject on purpose to one of the six', () => {
    for (const subject of SUBJECT_NAMES) expect(CHOICE_SUBJECTS, subject).toContain(CHOICE_OF[subject]);
    expect(Object.keys(CHOICE_OF).toSorted()).toEqual([...SUBJECT_NAMES].toSorted());
  });
  it('a hand-over request is under "approvals", which is on by email: the "needs you" email tells it (AIV-P2-233)', () => {
    expect(CHOICE_OF.owner_hand_over).toBe('approvals');
    // AIV-P5-061: a legal deadline reaches the admins by email unless they turned approvals off.
    expect(CHOICE_OF.data_correction).toBe('approvals');
    expect(SPOKEN_BY.owner_hand_over).toBeUndefined();
    expect(due([row('owner_hand_over', at(17, '15:00'))], at(18, '09:00'))).toEqual([['owner_hand_over']]);
    expect(due([row('owner_hand_over', at(17, '15:00'))], at(18, '09:00'), each({ emailOff: ['approvals'] }))).toEqual(
      [],
    );
  });
  it('the defaults: app on for all, email off for new candidates and news', () => {
    expect(DEFAULT_CHOICES).toEqual({ appOff: [], emailOff: ['candidates', 'news'], quiet: true, digest: true });
  });
  it('every place is an opaque path', () => {
    const ids = { jobId: 'j1', candidateId: 'p1', refId: 'r1' };
    expect(SUBJECT_NAMES.map((subject) => [subject, pathOf({ subject, ...ids })])).toEqual([
      ['proof_answered', '/app/candidates/p1?job=j1'],
      ['guide_to_approve', '/app/jobs/j1/rubric'],
      ['guide_approved', '/app/jobs/j1/import'],
      ['cv_received', '/app/inbox'],
      ['scorecard_due', '/app/interviews/r1'],
      ['interview_booked', '/app/interviews/r1'],
      ['email_not_delivered', '/app/candidates/p1?job=j1'],
      ['candidate_email_not_delivered', '/app/candidates/p1?job=j1'],
      ['support_reply', '/app/help/r1'],
      ['operator_message', '/app/notifications'],
      ['support_access', '/app/settings/support-access'],
      ['owner_hand_over', '/app/settings/members/roles'],
      ['data_correction', '/app/settings/data-requests'],
      ['problem_fixed', '/app/help'],
    ]);
  });
  it('a row that stands for several people or records opens their job or list', () => {
    const many = { jobId: 'j1', candidateId: null, refId: null };
    expect(pathOf({ subject: 'proof_answered', ...many })).toBe('/app/jobs/j1');
    expect(pathOf({ subject: 'email_not_delivered', ...many })).toBe('/app/jobs/j1/requests');
    expect(pathOf({ subject: 'interview_booked', ...many })).toBe('/app/interviews');
    expect(pathOf({ subject: 'support_reply', ...many })).toBe('/app/help');
  });
});

describe('quiet time and 09:00 (AIV-P2-182)', () => {
  it.each([
    ['Tuesday 20:00', at(17, '20:00'), at(18, '09:00')],
    ['Saturday 11:00', at(21, '11:00'), at(23, '09:00')],
    ['Friday 19:00', at(20, '19:00'), at(23, '09:00')],
    ['Tuesday 07:59', at(17, '07:59'), at(17, '09:00')],
  ])('%s is held', (_, happened, sent) => expect(quietUntil(happened, zone)).toEqual(sent));
  it.each([at(17, '11:00'), at(17, '08:00'), at(17, '18:59')])('%s is not quiet', (happened) =>
    expect(quietUntil(happened, zone)).toEqual(happened),
  );
  it('the next work-day 09:00 is strictly after, in the workspace’s zone', () => {
    expect(nextMorning(at(17, '09:00'), zone)).toEqual(at(18, '09:00'));
    // Friday 23:00 in London is Saturday in Dubai; in London it waits for Monday 09:00 GMT.
    expect(nextMorning(new Date('2026-11-20T23:00:00.000Z'), 'Europe/London')).toEqual(
      new Date('2026-11-23T09:00:00.000Z'),
    );
    // Across a clock change: Monday 30 March 2026 is UTC+1 in London.
    expect(nextMorning(new Date('2026-03-27T12:00:00.000Z'), 'Europe/London')).toEqual(
      new Date('2026-03-30T08:00:00.000Z'),
    );
  });
});

describe('a member email (AIV-P2-182)', () => {
  const quiet = at(17, '20:00');
  it('is not sent where the subject’s email is off', () => {
    for (const template of ['interview-scheduled', 'scorecard-reminder'] as const)
      expect(memberEmailAt(template, each({ emailOff: ['interviews'] }), at(17, '11:00'), zone)).toBeNull();
  });
  it('waits out quiet time, unless quiet time is off', () => {
    expect(memberEmailAt('rubric-approval', each(), quiet, zone)).toEqual(at(18, '09:00'));
    expect(memberEmailAt('rubric-approval', each({ quiet: false }), quiet, zone)).toEqual(quiet);
  });
  it('is left to the summary where it can carry it, and never a calendar file or a returned guide', () => {
    const summed = each({ digest: true });
    for (const template of [
      'evidence-request-answered',
      'rubric-approval',
      'rubric-approved',
      'scorecard-overdue',
    ] as const)
      expect(memberEmailAt(template, summed, at(17, '11:00'), zone), template).toBeNull();
    for (const template of ['interview-scheduled', 'interview-time-picked', 'rubric-returned'] as const)
      expect(memberEmailAt(template, summed, at(17, '11:00'), zone), template).not.toBeNull();
  });
  it('a reminder the member asked for keeps its own time', () => {
    expect(memberEmailAt('scorecard-reminder', each({ digest: true }), quiet, zone)).toEqual(quiet);
  });
});

describe('what the sweep emails (AIV-P2-183)', () => {
  const stored = row('support_reply', at(17, '15:00'));
  it('Scenario: Unseen by the morning: at Wednesday 09:00 and not before', () => {
    expect(due([stored], at(18, '08:59'))).toEqual([]);
    expect(due([stored], at(18, '09:00'))).toEqual([['support_reply']]);
  });
  it('leaves nights and weekends alone, also after the worker was down', () => {
    expect(due([stored], at(18, '22:00'))).toEqual([]);
    expect(due([stored], at(21, '10:00'))).toEqual([]);
  });
  it('Scenario: Act now: at once on a Saturday night', () => {
    expect(due([row('support_reply', at(21, '22:00'), 'act_now')], at(21, '22:00'))).toEqual([['support_reply']]);
  });
  it('never repeats what the subject’s own email told, with or without the summary', () => {
    const rows = (Object.keys(SPOKEN_BY) as NotificationSubject[]).map((s) => ({
      ...row(s, at(17, '15:00')),
      ownEmailAt: at(17, '15:00'),
    }));
    expect(due(rows, at(18, '09:00'))).toEqual([]);
    expect(due(rows, at(18, '09:00'), each({ digest: true }))).toEqual([]);
  });
  it('tells what no email of its own did; an overdue scorecard’s still comes without the summary', () => {
    const rows = (Object.keys(SPOKEN_BY) as NotificationSubject[]).map((s) => row(s, at(17, '15:00')));
    expect(due(rows, at(18, '09:00'))).toEqual([
      ['proof_answered'],
      ['guide_to_approve'],
      ['guide_approved'],
      ['support_access'],
    ]);
    expect(due(rows, at(18, '09:00'), each({ digest: true }))).toEqual([
      ['proof_answered', 'guide_to_approve', 'guide_approved', 'scorecard_due', 'support_access'],
    ]);
  });
  // "Act now" must reach someone: the subject's email choice does not stop it (who may not be emailed at all is the
  // sweep's to check: OUTBOUND, membership, job grant and address).
  it('Scenario: an operator’s act-now message goes though News email is off', () => {
    expect(due([row('operator_message', at(21, '22:00'), 'act_now')], at(21, '22:00'))).toEqual([['operator_message']]);
    expect(due([row('operator_message', at(17, '15:00'))], at(18, '09:00'))).toEqual([]);
  });
  it('one summary a day, one email each without it, none for a turned-off subject', () => {
    const rows = [stored, row('email_not_delivered', at(17, '15:00'))];
    expect(due(rows, at(18, '09:00'))).toEqual([['support_reply'], ['email_not_delivered']]);
    expect(due(rows, at(18, '09:00'), each({ digest: true }))).toEqual([['support_reply', 'email_not_delivered']]);
    expect(due(rows, at(18, '09:00'), each({ digest: true }), true)).toEqual([]);
    expect(due([], at(18, '09:00'), each({ digest: true }))).toEqual([]);
    expect(due(rows, at(18, '09:00'), each({ emailOff: ['support', 'evidence'] }))).toEqual([]);
  });
});
