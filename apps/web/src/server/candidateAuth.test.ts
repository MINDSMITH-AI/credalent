import { describe, expect, it, vi } from 'vitest';
import { authConfig, RECRUITER } from './auth';
import { CANDIDATE_SIDE } from './candidateAuth';

// AIV-P1-396: each side's Auth.js flow cookies are named apart from both sessions. Here, not in auth.test.ts: only the
// candidate side's own files read it (ADR-009, the recruiter-app-no-candidate-data rule).
vi.mock('./db', () => ({ getDb: () => ({}) }));
vi.mock('./env', () => ({ env: () => ({ auth: null, candidateAuth: null, platformOperators: new Set() }) }));

const settings = {
  secret: ['x'.repeat(32)],
  clientId: 'client',
  clientSecret: 'secret',
  issuer: 'https://tenant.credalent.example/v2.0',
  discovery: 'https://tenant.credalent.example/v2.0/.well-known/openid-configuration',
  google: null,
};

describe('session cookies per side', () => {
  // AIV-P0-011: one name each, so a candidate sign-in never writes, and a candidate page never reads, the recruiter's.
  // SAFETY: mutation check: named the candidate session cookie '__Host-credalent-session' -> this test failed
  it('keeps the candidate session in its own cookie', () => {
    expect(RECRUITER.cookie).toBe('__Host-credalent-session');
    expect(CANDIDATE_SIDE.cookie).toBe('__Host-credalent-candidate');
  });
});

describe('flow cookies per side', () => {
  // Auth.js reads every cookie whose name starts with the session cookie's as a chunk of the session, so a flow cookie
  // named `__Host-credalent-candidate.csrf-token` broke every candidate session (ERR_JWE_INVALID).
  // SAFETY: mutation check: named the candidate flow cookies 'credalent-candidate' -> this test failed
  it('no flow cookie name starts with either session cookie name', () => {
    const sessions = [RECRUITER.cookie, CANDIDATE_SIDE.cookie];
    for (const side of [RECRUITER, CANDIDATE_SIDE]) {
      const { sessionToken, ...flow } = authConfig(settings, false, side).cookies ?? {};
      expect(sessionToken?.name).toBe(side.cookie);
      expect(Object.keys(flow)).toHaveLength(5);
      for (const cookie of Object.values(flow))
        for (const session of sessions) expect(cookie?.name?.startsWith(session)).toBe(false);
    }
  });
});
