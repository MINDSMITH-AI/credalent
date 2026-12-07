import { describe, expect, it } from 'vitest';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { CANDIDATE_HOME, CANDIDATE_SIGN_IN, candidateSafeNext, signInHref } from './candidateSignIn';

describe('candidateSafeNext', () => {
  it.each([
    '/candidates/me',
    '/candidates',
    '/candidates?x=1',
    '/jobs',
    '/jobs?q=qa#top',
    '/jobs/senior-ai-engineer-3f9a1c0b2d4e/apply',
  ])('keeps %s', (path) => {
    expect(candidateSafeNext(path)).toBe(path);
  });

  // SAFETY: mutation check: returned the parsed path without the /candidates and /jobs check -> the /app, /jobsearch and dot-segment cases failed
  it.each([
    '/app',
    '/app/jobs',
    '/candidatesx',
    '/candidates/../app',
    '/jobsearch',
    '/jobs/../app/jobs',
    '/jobs/%2e%2e/app',
    '/jobs/.%2E/app',
    '/jobs\\..\\app',
    '/jobs/..//evil.example',
    '/jobs/\t../app',
    'https://other.example/jobs',
    '//other.example/jobs',
    '/\\other.example/jobs',
    'https://evil.example/candidates',
    '//evil.example/candidates',
    '/\\evil.example/candidates',
    '/.//evil.example/candidates',
    '/%2e//evil.example',
    'javascript:alert(1)',
    'candidates',
    '',
    undefined,
  ])('turns %j into My applications', (value) => {
    expect(candidateSafeNext(value)).toBe(CANDIDATE_HOME);
  });
});

it('signInPath on the candidate sign-in page remembers where the candidate was going', () => {
  expect(signInPath('/candidates/me', '?tab=open', CANDIDATE_SIGN_IN)).toBe(
    '/candidates/sign-in?next=%2Fcandidates%2Fme%3Ftab%3Dopen',
  );
});

it('signInHref remembers where to go, and is plain for My applications', () => {
  expect(signInHref('/jobs/qa-lead/apply')).toBe('/candidates/sign-in?next=%2Fjobs%2Fqa-lead%2Fapply');
  expect(signInHref(CANDIDATE_HOME)).toBe(CANDIDATE_SIGN_IN);
});
