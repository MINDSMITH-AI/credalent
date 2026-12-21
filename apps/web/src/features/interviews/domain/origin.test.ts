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
    expect(navOf({ kind: 'interviews' })).toBeNull();
    expect(navOf(null)).toBeNull();
  });
});

describe('the job tab and job filter (AIV-P1-E23)', () => {
  it('keeps an allowlisted tab or job in the token and drops anything else', () => {
    const jobId = '0b9f6f0e-6d0e-4f4e-9f5e-3f1f2b7c8a11';
    expect(originOfPage(`/app/jobs/${jobId}/interviews`, new URLSearchParams('tab=scorecards-due'))).toEqual({
      kind: 'job',
      jobId,
      tab: 'scorecards-due',
    });
    expect(originOfPage(`/app/jobs/${jobId}/interviews`, new URLSearchParams('tab=nope'))).toEqual({
      kind: 'job',
      jobId,
    });
    expect(originOfPage('/app/interviews', new URLSearchParams(`job=${jobId}`))).toEqual({
      kind: 'interviews',
      job: jobId,
    });
    expect(originOfPage('/app/interviews', new URLSearchParams('job=not-an-id'))).toEqual({ kind: 'interviews' });
  });
});
