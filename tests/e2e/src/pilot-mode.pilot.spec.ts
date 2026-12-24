import { createDb } from '@credalent/db/client';
import { portalPath } from '@credalent/evidence';
import { createPublicJobs } from '@credalent/jobs/composition';
import { expect, test, type Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { t } from './a11y.ts';
import { signIn, signInOperator } from './auth.ts';
import { jobFor, onSmallPlan } from './plans.ts';
import { sendToYoussef } from './portalRequest.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-094: the pilot-mode project's app runs with PILOT_MODE unset, so on, as dev and the pilot do. The candidate
// site answers 404, nothing links into it, and no price or plan shows; recruiters and operators work as before
// (pilot-journey.spec.ts runs on this app too). AP (seed.ts) plays the pilot recruiter: personas.md's Layla Haddad is
// not seeded. Server actions refusing before they read input: startCandidateSignIn.test.ts, completeSignUp.test.ts and
// tests/integration/src/apply.test.ts.
// Synthetic people only.

const PIA = 'pia.platform@example.com';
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

// AIV-P5-005: while the pilot runs the sitemap lists the website only, never a job page.
test('the sitemap lists no job page', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('<loc>');
  expect(xml).not.toContain('/jobs');
  expect(xml).not.toContain(slug);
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
  '/candidates/me/applications',
];

/** The standard not-found page: no candidate-site header, no Plus offer and no price. */
async function expectNotFound(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: t('access.notFoundTitle') })).toBeVisible();
  // The standard 404's title, branded by the root template, not the candidate site's.
  await expect(page).toHaveTitle(`${t('pageTitles.notFound')} · ${t('app.title')}`);
  await expect(page.getByRole('navigation', { name: 'Candidate site' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/\bPlus\b/);
  await expect(page.locator('body')).not.toContainText(PRICE);
}

/** No price, and no link into the closed candidate site. */
async function expectNoPriceOrCandidateLink(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBeLessThan(400);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.locator('body'), path).not.toContainText(PRICE);
  await expect(page.locator('a[href^="/candidates"], a[href^="/jobs"]'), path).toHaveCount(0);
}

const hrefsIn = async (page: Page, nav: string) =>
  (
    await page
      .getByRole('navigation', { name: nav })
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''))
  ).filter((href) => href.startsWith('/'));

// SAFETY: mutation check: removed candidateSite() from (candidate)/layout.tsx -> this test failed (the 404 page rendered inside the candidate-site header)
test('Scenario Outline: Every candidate-site address answers 404, signed out', async ({ page }) => {
  for (const path of pages()) await expectNotFound(page, path);
});

// The body too: a page renders beside its layout, so a redirect it threw would be in the 404's payload.
// SAFETY: mutation check: redirected before candidateSite() in candidates/jobs/[[...path]] -> this test failed (the body named /jobs)
test('Scenario: Closed while the pilot runs: 404 with no redirect, so no address gives the site away', async ({
  request,
}) => {
  for (const path of pages()) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['location'], path).toBeUndefined();
    expect((await response.text()).includes('NEXT_REDIRECT'), path).toBe(false);
  }
});

test('Scenario Outline: Every candidate-site address answers 404, signed in as a recruiter', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  await expect(page).toHaveURL(/\/app$/);
  for (const path of pages()) await expectNotFound(page, path);
});

// SAFETY: mutation check: removed candidateSite() from the candidate-auth route handler -> this test failed (/api/candidate-auth/signin answered 302)
test('Scenario Outline: The candidate Auth.js endpoints and the public jobs API answer 404', async ({ request }) => {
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
});

test('Scenario: A recruiter signs in to My desk, and every sidebar page shows no price and no candidate-site link', async ({
  page,
}) => {
  await signIn(page, { email: 'ap@example.com' });
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  const paths = await hrefsIn(page, 'Primary');
  expect(paths).toContain('/app/jobs');
  for (const path of paths) await expectNoPriceOrCandidateLink(page, path);
});

// AIV-P5-039: the pilot shows no plan, price or limit anywhere, so the operator's feature master is not found either.
// SAFETY: mutation check: removed the pilotMode check from server/operator.ts billingConsole -> this test failed (200, the master rendered)
test('Scenario: The pilot shows no feature master: an operator gets 404 and no feature is listed', async ({ page }) => {
  await signInOperator(page, PIA);
  const response = await page.goto('/ops/billing/features');
  expect(response?.status()).toBe(404);
  await expect(page.locator('body')).not.toContainText('core.members');
  await expect(page.getByRole('button', { name: 'Add a feature' })).toHaveCount(0);
});

// AIV-P5-027: the pilot shows no plan or price, so the operator's plans are not found either (the /ops/billing layout).
// SAFETY: mutation check: removed the pilotMode check from server/operator.ts billingConsole -> this test failed (200, the plans rendered)
test('Scenario: The pilot shows no plans: an operator gets 404 on the list and on Create a plan', async ({ page }) => {
  await signInOperator(page, PIA);
  for (const path of [
    '/ops/billing/plans',
    '/ops/billing/plans/new',
    '/ops/billing/plans/0190d4a2-0000-7000-8000-00000000b001/edit',
  ]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
  }
  await expect(page.getByRole('link', { name: 'Create plan' })).toHaveCount(0);
});

// AIV-P5-028: the pilot shows no price or subscription, so Create a subscription is not found either.
// SAFETY: mutation check: removed the pilotMode check from server/operator.ts billingConsole -> this test failed (200, the form rendered)
test('Scenario: The pilot shows no Create a subscription: an operator gets 404', async ({ page }) => {
  await signInOperator(page, PIA);
  const response = await page.goto('/ops/billing/new');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('button', { name: 'Create subscription' })).toHaveCount(0);
});

test('Scenario: The apply-link icon of a job with a public listing gives no link', async ({ page }) => {
  // seed.ts's candidate-site employer: its five jobs are listed on the (closed) candidate site.
  await signIn(page, { email: 'employer@example.com' });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer', exact: true }).click();
  await page.getByRole('link', { name: /^1\. Scoring guide/ }).click();
  await page.getByRole('button', { name: 'Apply link and visibility' }).click();
  await expect(page.getByLabel('Link for candidates')).toHaveCount(0);
  await expect(page.getByText(/candidate site opens after the pilot/)).toBeVisible();
  await expect(page.locator('a[href^="/candidates"], a[href^="/jobs"]')).toHaveCount(0);
});

test('Scenario: Workspace sign-up and invitations stay open', async ({ page }) => {
  await page.goto('/signup/start');
  await expect(page.getByRole('heading', { name: 'Mock tenant sign-in' })).toBeVisible();
  expect((await page.goto('/invite'))?.status()).toBeLessThan(400);
  expect((await page.goto('/sign-in'))?.status()).toBe(200);
});

test('Scenario: An operator lands on /ops; no Plan column or price shows on any console page', async ({ page }) => {
  await signInOperator(page, PIA);
  const paths = await hrefsIn(page, 'Operations');
  expect(paths).toContain('/ops/workspaces');
  for (const path of paths) await expectNoPriceOrCandidateLink(page, path);

  await page.goto('/ops/workspaces');
  const rows = page
    .getByRole('table', { name: 'Workspaces' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell') });
  await expect(rows.first()).toBeVisible();
  // Rows keep arriving after the first paints, so assert on content, not a count taken mid-load.

  await rows.first().getByRole('link').first().click();
  await expect(page).toHaveURL(/\/ops\/workspaces\/[0-9a-f-]{36}$/);
  await expect(page.locator('dt', { hasText: /^Plan$/ })).toHaveCount(0);
  await expectNoPriceOrCandidateLink(page, new URL(page.url()).pathname);
});

test('Scenario: Nothing links into the closed candidate site from the website, ', async ({ page }) => {
  await expectNoPriceOrCandidateLink(page, '/');
  await expect(page.getByRole('link', { name: 'For candidates' })).toHaveCount(0);
});

// AIV-P3-013: the link pilot candidates get by email works with the candidate site closed, and offers no account.
test("an evidence request's emailed link opens, with no question about an account", async ({ page }) => {
  const { token } = await sendToYoussef();
  await page.goto(portalPath(token));
  await expect(page.getByRole('button', { name: t('portal.send') })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: t('portal.linkConsent') })).toHaveCount(0);
});

// AIV-P5-043: with the pilot on every feature is on, whatever the plan says.
test('the pilot locks nothing for a workspace on a plan without the features', async ({ page }) => {
  const email = `omar+pilotplan-${Date.now()}@example.com`;
  const made = await approvedWorkspace(email, `Pilot plan ${Date.now()}`);
  const jobId = await jobFor(made, 'Data Engineer');
  await onSmallPlan(made.workspaceId);
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { level: 1, name: t('jobNew.title') })).toBeVisible();
  await page.goto(`/app/jobs/${jobId}/pack`);
  await expect(page.getByRole('heading', { name: t('featureLock.title') })).toHaveCount(0);
  await page.goto('/app/settings#members');
  const invite = page.getByRole('button', { name: t('members.invite.title'), exact: true });
  await expect(invite).toBeVisible();
  await expect(invite).not.toHaveAttribute('aria-disabled', 'true');
  expect((await page.request.get(`/app/jobs/${jobId}/audit/export`)).status()).toBe(200);
});
