import { createDb } from '@credalent/db/client';
import { createPublicJobs } from '@credalent/jobs/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { t } from './a11y.ts';
import { signIn } from './auth.ts';

// AIV-P2-094: the pilot-mode project's app runs with PILOT_MODE unset, so on, as dev and the pilot do. The candidate
// site answers 404 and no price or plan shows; recruiters work as before (recruiter-journey.spec.ts runs on this app
// too). AP (seed.ts) plays the pilot recruiter: personas.md's Layla Haddad is not seeded. The rest is proven below:
// server actions (startCandidateSignIn.test.ts, completeSignUp.test.ts, answerRequest.test.ts, apply.test.ts), the
// operator's plans and subscriptions (operator.test.ts), no feature lock (entitlements.test.ts).
// Synthetic people only.

// A price reads "AED 49 a month"; the catalogue's own words ("a month end") are not one.
const PRICE = /\bAED\b|\d a month\b/;

let slug = '';
test.beforeAll(async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [job] = await createPublicJobs(db).listPublicJobs();
    if (!job) throw new Error('seed.ts published no candidate-site job');
    slug = job.slug;
  } finally {
    await db.$client.end();
  }
});

const pages = () => [
  '/candidates',
  '/jobs',
  `/jobs/${slug}`,
  `/jobs/${slug}/apply`,
  // The jobs' old addresses (AIV-P3-016).
  '/candidates/jobs',
  '/candidates/jobs?q=AI&page=2',
  `/candidates/jobs/${slug}`,
  `/candidates/jobs/${slug}/apply`,
  '/candidates/signup',
  '/candidates/sign-in',
  '/candidates/me',
  '/candidates/me/notifications',
  '/candidates/me/applications',
];

// The body too: a page renders beside its layout, so a redirect it threw would be in the 404's payload.
// SAFETY: mutation check: removed candidateSite() from (candidate)/layout.tsx -> this test failed (the 404 page rendered inside the candidate-site header)
// SAFETY: mutation check: redirected before candidateSite() in candidates/jobs/[[...path]] -> this test failed (the body named /jobs)
// SAFETY: mutation check: removed candidateSite() from the candidate-auth route handler -> this test failed (/api/candidate-auth/signin answered 302)
test('Scenario: The closed candidate site answers 404, pages and endpoints, with no redirect', async ({
  page,
  request,
}) => {
  for (const path of pages()) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['location'], path).toBeUndefined();
    expect((await response.text()).includes('NEXT_REDIRECT'), path).toBe(false);
  }
  // No candidate session or sign-in cookie is set either.
  for (const path of ['/api/candidate-auth/signin', '/api/candidate-auth/session', `/api/public/jobs/${slug}`]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['set-cookie'], path).toBeUndefined();
  }
  expect((await request.post('/candidates/cv-check/run', { data: '%PDF-' })).status()).toBe(404);
  const signOut = await request.post('/api/candidate-auth/signout', { maxRedirects: 0 });
  expect(signOut.status()).toBe(404);
  expect(signOut.headers()['set-cookie']).toBeUndefined();

  // The standard not-found page: no candidate-site header.
  await page.goto('/candidates');
  await expect(page.getByRole('heading', { level: 1, name: t('access.notFoundTitle') })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Candidate site' })).toHaveCount(0);
  // AIV-P5-005: the sitemap lists the website only; workspace sign-up and invitations stay open.
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('<loc>');
  expect(xml).not.toContain('/jobs');
  expect(xml).not.toContain('/candidates');
  expect((await request.get('/invite')).status()).toBeLessThan(400);
  expect((await request.get('/sign-in')).status()).toBe(200);
});

test('Scenario: A recruiter signs in to My desk, and every sidebar page shows no price and no candidate-site link', async ({
  page,
}) => {
  await signIn(page, { email: 'ap@example.com' });
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  const paths = (
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''))
  ).filter((href) => href.startsWith('/'));
  expect(paths).toContain('/app/jobs');
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBeLessThan(400);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('body'), path).not.toContainText(PRICE);
    await expect(page.locator('a[href^="/candidates"], a[href^="/jobs"]'), path).toHaveCount(0);
  }
});
