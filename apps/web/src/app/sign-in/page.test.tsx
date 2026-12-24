import { beforeEach, describe, expect, it, vi } from 'vitest';
import SignInPage from './page.tsx';

const state = vi.hoisted(() => ({ candidate: null as string | null, pilot: false }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => state.candidate }));
vi.mock('@/server/flags', () => ({ pilotMode: () => state.pilot }));
vi.mock('@/server/auth', () => ({ googleConfigured: () => false }));
vi.mock('@/features/sign-in/services/continueWithEmail.ts', () => ({ continueWithEmail: async () => undefined }));

beforeEach(() => {
  state.candidate = null;
  state.pilot = false;
});

const notice = async () =>
  (await SignInPage({ searchParams: Promise.resolve({}) } as never)).props.candidateNotice as {
    text: string;
    link: string;
  } | null;

// AIV-P1-348 D-19: /app with no recruiter session redirects here (proxy.ts), so this page is where both doors tell a
// signed-in candidate where they are.
describe('the recruiter sign-in page and a candidate session', () => {
  // SAFETY: mutation check: passed candidateNotice={null} always -> this test failed
  it('tells a signed-in candidate so, with the way to My applications', async () => {
    state.candidate = 'candidate-user';
    expect(await notice()).toEqual({
      text: 'You are signed in as a candidate. To hire, sign in as a recruiter below.',
      link: 'Go to My applications',
    });
  });

  it('says nothing with no candidate session, or while the pilot closes the candidate site', async () => {
    expect(await notice()).toBeNull();
    state.candidate = 'candidate-user';
    state.pilot = true;
    expect(await notice()).toBeNull();
  });
});

describe('the Google button', () => {
  // SAFETY: mutation check: rendered the Google button whatever the settings -> this test failed
  it('is offered only when Google is configured', async () => {
    expect((await SignInPage({ searchParams: Promise.resolve({}) } as never)).props.google).toBe(false);
  });
});
