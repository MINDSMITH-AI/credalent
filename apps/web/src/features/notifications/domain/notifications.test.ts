import { describe, expect, it } from 'vitest';
import { listHref, placeOf, viewSchema, type ShownNotification } from './notifications.ts';

const row = (subject: ShownNotification['subject'], more: Partial<ShownNotification> = {}) =>
  ({ subject, jobId: 'j1', candidateId: 'p1', refId: 'r1', ...more }) as ShownNotification;

describe('where each notification opens (AIV-P2-180)', () => {
  it.each([
    ['proof_answered', '/app/candidates/p1?job=j1'],
    ['guide_to_approve', '/app/jobs/j1/rubric'],
    ['guide_approved', '/app/jobs/j1/import'],
    ['cv_received', '/app/inbox'],
    ['scorecard_due', '/app/interviews/r1'],
    ['interview_booked', '/app/interviews/r1'],
    ['email_not_delivered', '/app/candidates/p1?job=j1'],
    ['candidate_email_not_delivered', '/app/candidates/p1?job=j1'],
    ['support_reply', '/app/help/r1'],
  ] as const)('%s opens %s', (subject, href) => {
    expect(placeOf(row(subject)).href).toBe(href);
  });

  it('a row that stands for several people or records opens their job or list', () => {
    const many = { candidateId: null, refId: null };
    expect(placeOf(row('proof_answered', many)).href).toBe('/app/jobs/j1');
    expect(placeOf(row('email_not_delivered', many)).href).toBe('/app/jobs/j1/requests');
    expect(placeOf(row('interview_booked', many)).href).toBe('/app/interviews');
    expect(placeOf(row('support_reply', many)).href).toBe('/app/help');
  });
});

describe('the address of the page (AIV-P2-181)', () => {
  it('carries the tab and page only, and anything else reads as the first page of All', () => {
    expect(listHref('all')).toBe('/app/notifications');
    expect(listHref('needs_you', 3)).toBe('/app/notifications?tab=needs_you&page=3');
    expect(viewSchema.parse({ tab: 'needs_you', page: '3' })).toEqual({ tab: 'needs_you', page: 3 });
    expect(viewSchema.parse({ tab: 'Sara', page: '-1' })).toEqual({ tab: 'all', page: 1 });
  });
});
