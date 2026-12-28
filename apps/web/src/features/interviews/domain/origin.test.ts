import { describe, expect, it } from 'vitest';
import { encodeOrigin, navOf, originOfPage, parseOrigin, PLAIN_TRAIL, resolveOrigin, type Origin } from './origin.ts';

const JOB = '0190d4a2-0000-7000-9000-000000000001';
const OTHER = '0190d4a2-0000-7000-9000-000000000002';
const PERSON = '0190d4a2-0000-7000-9000-000000000003';
const interview = { jobId: JOB, candidateId: PERSON, profileHref: `/app/candidates/${PERSON}?job=${JOB}` };
const token = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('=', '');

describe('parseOrigin', () => {
  it('reads back what it encoded', () => {
    const origin: Origin = { kind: 'interviews', show: 'week', date: '2026-12-21' };
    expect(parseOrigin(encodeOrigin(origin))).toEqual(origin);
  });

  // SAFETY: mutation check: replaced the strict object with a loose one -> 'refuses an external address' failed.
  it.each([
    ['an external address', { kind: 'job', jobId: JOB, returnTo: 'https://evil.example' }],
    ['a name', { kind: 'candidate', personId: PERSON, name: 'Sara Al Qahtani' }],
    ['an unknown kind', { kind: 'admin' }],
    ['an Inbox origin with search text', { kind: 'inbox', q: 'Sara' }],
    ['a job that is not an id', { kind: 'job', jobId: 'Senior AI Engineer' }],
    ['a date that is not one', { kind: 'interviews', date: 'next week' }],
  ])('refuses %s', (_, value) => {
    expect(parseOrigin(token(value))).toBeNull();
  });

  it.each([undefined, null, '', 'not base64!', '/app/jobs', 'a'.repeat(500), ['x']])('refuses %j', (value) => {
    expect(parseOrigin(value)).toBeNull();
  });
});

describe('originOfPage', () => {
  const none = { get: () => null };
  it('knows a job tab, the global page with its view, and a profile', () => {
    expect(originOfPage(`/app/jobs/${JOB}/interviews`, none)).toEqual({ kind: 'job', jobId: JOB });
    const params = new URLSearchParams({ show: 'week', date: '2026-12-21', q: 'Sara' });
    expect(originOfPage('/app/interviews', params)).toEqual({ kind: 'interviews', show: 'week', date: '2026-12-21' });
    expect(originOfPage(`/app/candidates/${PERSON}`, none)).toEqual({ kind: 'candidate', personId: PERSON });
    expect(originOfPage('/app/inbox', none)).toBeNull();
  });
  it('drops a bad value and anything not allowed, so a search never rides along', () => {
    const params = new URLSearchParams({ show: 'bogus', q: 'Sara' });
    expect(originOfPage('/app/interviews', params)).toEqual({ kind: 'interviews' });
  });
});

describe('the global list filters in the origin (AIV-P1-713)', () => {
  it('carries the tab and the job, interviewer, round and status filters back to the same list', () => {
    const params = new URLSearchParams({
      tab: 'scorecards-due',
      job: JOB,
      interviewer: OTHER,
      round: '1',
      status: 'scorecard_due',
    });
    const origin = originOfPage('/app/interviews', params);
    expect(origin).toEqual({
      kind: 'interviews',
      tab: 'scorecards-due',
      job: JOB,
      interviewer: OTHER,
      round: 1,
      status: 'scorecard_due',
    });
    expect(resolveOrigin(origin, interview).back).toBe(
      `/app/interviews?tab=scorecards-due&job=${JOB}&interviewer=${OTHER}&round=1&status=scorecard_due`,
    );
  });
  // SAFETY: mutation check: allowed any string for `job` -> 'refuses a name as a filter' failed.
  it('refuses a name as a filter, so a search or a candidate name cannot ride in the token', () => {
    expect(parseOrigin(token({ kind: 'interviews', job: 'Senior AI Engineer' }))).toBeNull();
    expect(parseOrigin(token({ kind: 'interviews', search: 'Sara' }))).toBeNull();
    const params = new URLSearchParams({ job: 'Senior AI Engineer', search: 'Sara', round: '1' });
    expect(originOfPage('/app/interviews', params)).toEqual({ kind: 'interviews', round: 1 });
  });
});

describe('a bad value drops its own key only (AIV-P1-713)', () => {
  it('keeps the rest of the origin when one value is bad', () => {
    const params = new URLSearchParams({ show: 'week', tab: 'bogus', job: 'not-an-id', round: '1' });
    expect(originOfPage('/app/interviews', params)).toEqual({ kind: 'interviews', show: 'week', round: 1 });
  });
  it('carries a job tab and drops an unknown one', () => {
    expect(originOfPage(`/app/jobs/${JOB}/interviews`, new URLSearchParams({ tab: 'to-schedule' }))).toEqual({
      kind: 'job',
      jobId: JOB,
      tab: 'to-schedule',
    });
    expect(originOfPage(`/app/jobs/${JOB}/interviews`, new URLSearchParams({ tab: 'bogus' }))).toEqual({
      kind: 'job',
      jobId: JOB,
    });
    expect(resolveOrigin({ kind: 'job', jobId: JOB, tab: 'completed' }, interview).back).toBe(
      `/app/jobs/${JOB}/interviews?tab=completed`,
    );
  });
});

describe('resolveOrigin', () => {
  it('returns to the job the recruiter came from and keeps Jobs lit', () => {
    const trail = resolveOrigin({ kind: 'job', jobId: JOB, view: 'completed' }, interview);
    expect(trail.back).toBe(`/app/jobs/${JOB}/interviews?view=completed`);
    expect(trail.steps.map((s) => s.label)).toEqual(['jobs', 'job', 'interviews']);
    expect(trail.nav).toBe('jobs');
  });
  it('returns to the same calendar week', () => {
    const trail = resolveOrigin({ kind: 'interviews', show: 'week', date: '2026-12-21' }, interview);
    expect(trail.back).toBe('/app/interviews?show=week&date=2026-12-21');
    expect(trail.nav).toBe('interviews');
  });
  it('returns to the profile', () => {
    const trail = resolveOrigin({ kind: 'candidate', personId: PERSON }, interview);
    expect(trail.back).toBe(interview.profileHref);
    expect(trail.nav).toBe('candidates');
  });
  it('is the plain Interviews list with no origin', () => {
    expect(resolveOrigin(null, interview)).toEqual(PLAIN_TRAIL);
    expect(resolveOrigin({ kind: 'inbox' }, interview)).toEqual(PLAIN_TRAIL);
  });
  // SAFETY: mutation check: removed the jobId comparison -> 'ignores a job or person this interview is not of' failed.
  it('ignores a job or person this interview is not of', () => {
    expect(resolveOrigin({ kind: 'job', jobId: OTHER }, interview)).toEqual({ ...PLAIN_TRAIL, fallback: true });
    expect(resolveOrigin({ kind: 'candidate', personId: OTHER }, interview)).toEqual({
      ...PLAIN_TRAIL,
      fallback: true,
    });
  });
});

describe('navOf', () => {
  it('lights the section the work was in', () => {
    expect(navOf({ kind: 'job', jobId: JOB })).toBe('jobs');
    expect(navOf(parseOrigin(encodeOrigin({ kind: 'inbox' })))).toBe('inbox');
    expect(navOf({ kind: 'interviews' })).toBeNull();
    expect(navOf(null)).toBeNull();
  });
});

describe("a job tab's filters in the origin (AIV-P1-710)", () => {
  it('carries the tab and the interviewer, round and status filters back to the same job tab, and no name or search', () => {
    const params = new URLSearchParams({
      tab: 'upcoming',
      interviewer: OTHER,
      round: '2',
      status: 'scheduled',
      search: 'Sara',
      job: OTHER,
    });
    const origin = originOfPage(`/app/jobs/${JOB}/interviews`, params);
    expect(origin).toEqual({
      kind: 'job',
      jobId: JOB,
      tab: 'upcoming',
      interviewer: OTHER,
      round: 2,
      status: 'scheduled',
    });
    expect(resolveOrigin(parseOrigin(encodeOrigin(origin as Origin)), interview).back).toBe(
      `/app/jobs/${JOB}/interviews?tab=upcoming&interviewer=${OTHER}&round=2&status=scheduled`,
    );
  });
  // SAFETY: mutation check: allowed any string for `interviewer` in FiltersSchema -> this test failed (the name was kept)
  it('refuses a name as the interviewer and a second job', () => {
    expect(parseOrigin(token({ kind: 'job', jobId: JOB, interviewer: 'Rashid Al Nuaimi' }))).toBeNull();
    expect(parseOrigin(token({ kind: 'job', jobId: JOB, job: OTHER }))).toBeNull();
  });
});
