import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { parseSignUpForm, signUpHref, signUpNext, signUpStep } from './signup.ts';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe('signUpStep', () => {
  it('shows the sign-up panel when signed out', () => {
    expect(signUpStep(null, null)).toBe('signedOut');
  });

  it('asks for full name and work type until the account has both', () => {
    expect(signUpStep('u1', null)).toBe('profile');
    expect(signUpStep('u1', { fullName: null, workType: null })).toBe('profile');
    expect(signUpStep('u1', { fullName: 'Huda Al Mansoori', workType: null })).toBe('profile');
  });

  // Scenario: Someone who already has a candidate account.
  it('sends a signed-up candidate to My applications', () => {
    expect(signUpStep('u1', { fullName: 'Huda Al Mansoori', workType: 'ai_llm_engineering' })).toBe('done');
  });
});

describe('parseSignUpForm', () => {
  it('accepts a full name (trimmed) and one of the published job types, and reads nothing else', () => {
    expect(
      parseSignUpForm(
        form({ fullName: '  Huda Al Mansoori ', workType: 'ai_llm_engineering', userId: 'someone-else' }),
        CATALOGUE_V1,
      ),
    ).toEqual({ input: { fullName: 'Huda Al Mansoori', workType: 'ai_llm_engineering' } });
    for (const { key: workType } of CATALOGUE_V1.jobTypes)
      expect(parseSignUpForm(form({ fullName: 'Huda Al Mansoori', workType }), CATALOGUE_V1)).toHaveProperty('input');
  });

  // Scenario: Full name is required.
  it('refuses a blank full name and a missing or unknown work type, keeping what was typed', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const refused = parseSignUpForm(form({ fullName: '   ', workType: 'astronaut' }), CATALOGUE_V1);
    expect(refused).toEqual({
      errors: { fullName: 'fullNameRequired', workType: 'workTypeRequired' },
      failed: false,
      values: { fullName: '   ', workType: 'astronaut' },
    });
    expect(t('candidate.signup.errors.fullNameRequired')).toBe('Enter your full name.');
    expect(parseSignUpForm(form({ fullName: 'L'.repeat(201), workType: 'sales' }), CATALOGUE_V1)).toMatchObject({
      errors: { fullName: 'fullNameTooLong' },
    });
    expect(parseSignUpForm(new FormData(), CATALOGUE_V1)).toMatchObject({
      errors: { fullName: 'fullNameRequired', workType: 'workTypeRequired' },
    });
  });
});

describe('signUpNext and signUpHref', () => {
  const apply = '/jobs/senior-ai-engineer/apply';
  it('keeps a candidate page and round-trips it through the sign-up address', () => {
    expect(signUpNext(apply)).toBe(apply);
    expect(signUpHref(apply)).toBe('/candidates/signup?next=%2Fjobs%2Fsenior-ai-engineer%2Fapply');
    expect(signUpNext(new URL(signUpHref(apply), 'http://x').searchParams.get('next'))).toBe(apply);
  });

  it('keeps the job when a sign-up or sign-in that failed is tried again', () => {
    expect(signUpNext(signUpHref(apply))).toBe(apply);
    expect(signUpNext(signInHref(`${apply}?a=1`))).toBe(`${apply}?a=1`);
    expect(signUpHref(signUpHref(apply))).toBe(signUpHref(apply));
    expect(signUpNext(signInHref('/app'))).toBe('/candidates/me');
  });

  // SAFETY: mutation check: looked the nested next up recursively, then dropped the length limit -> this test failed each time
  it('looks one address deep and refuses a long one, so a crafted next costs nothing', () => {
    const nested = (depth: number) =>
      Array.from({ length: depth }).reduce<string>((to) => `/candidates/signup?next=${encodeURIComponent(to)}`, apply);
    expect(signUpNext(nested(1))).toBe(apply);
    expect(signUpNext(nested(2))).toBe('/candidates/me');
    expect(signUpNext('/candidates/signup?next='.repeat(40_000) + apply)).toBe('/candidates/me');
    expect(signUpNext(`/jobs?q=${'a'.repeat(1_000_000)}`)).toBe('/candidates/me');
  });

  // SAFETY: mutation check: returned candidateSafeNext(value) without the sign-up and sign-in check -> this test failed
  it('never returns to the recruiter app, another site, sign-up or sign-in', () => {
    for (const value of [
      '/app',
      'https://evil.example/candidates',
      'https://other.example/jobs',
      '//other.example/jobs',
      '/jobs/../app/jobs',
      '/jobs/%2e%2e/app',
      '/jobs\\..\\app',
      '/jobsearch',
      '/candidates/signup',
      '/candidates/signup?next=x',
      '/candidates/sign-in',
      '/candidates/sign-in?next=%2Fcandidates%2Fme',
      null,
    ])
      expect(signUpNext(value)).toBe('/candidates/me');
    expect(signUpHref('/candidates/me')).toBe('/candidates/signup');
  });
});

describe('what sign-up promises (AIV-P1-492)', () => {
  it('lists no CV check among the free features', async () => {
    const { candidate } = (await intlConfig('en', defaultTimeZone)).messages as unknown as {
      candidate: { signup: object };
    };
    const words = JSON.stringify(candidate.signup);
    expect(words).toContain('What you get, free');
    expect(words).not.toMatch(/CV (check|matches)/i);
  });
});
