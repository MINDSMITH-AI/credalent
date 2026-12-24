import { expect, test, type BrowserContext } from '@playwright/test';
import { expectAccessible } from './gallery.ts';

// AIV-P0-011: candidate sign-in on a separate session, against the mocked tenant (tests/e2e/mock-oidc.ts) standing in
// for the candidate app registration and user flow. Sara has a candidate account (seed.ts), so her sign-in lands on
// My applications; sign-up and the separate recruiter session are candidate-signup.spec.ts. The return address, the
// refused Google sign-in and an environment with no candidate sign-in are unit tests (candidateSignIn.test.ts,
// user.test.ts, startCandidateSignIn.test.ts, proxy.test.ts).

const RECRUITER_COOKIE = '__Host-credalent-session';
const CANDIDATE_COOKIE = '__Host-credalent-candidate';
const cookie = async (context: BrowserContext, name: string) => (await context.cookies()).find((c) => c.name === name);

test('Scenario: A candidate signs in from My applications and lands back there', async ({ page, context }) => {
  await page.goto('/candidates/me');
  await expect(page).toHaveURL(/\/candidates\/sign-in\?next=%2Fcandidates%2Fme$/);
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('sara@example.com');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/candidates\/me$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My applications' })).toBeVisible();
  // The candidate layout reads the candidate session: no offer to create an account (AIV-P1-335).
  await expect(page.getByRole('banner').getByRole('link', { name: 'Create free account' })).toHaveCount(0);
  expect(await cookie(context, CANDIDATE_COOKIE)).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });
  expect(await cookie(context, RECRUITER_COOKIE)).toBeUndefined();
  await expectAccessible(page);
});
