import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { onOperatorTeam } from './workspaces.ts';

// AGENTS.md 2.8 (AIV-P1-729): the suite's one place for a refused role or tenant, one case per kind of entry point. The
// rules are proven below; these prove that the proxy, layouts, error pages and route handlers answer a real request.
const REFUSED = 'You do not have access to this';
const DEAD = 'A'.repeat(43);

/** AP's Senior AI Engineer in workspace "Demo" (seed.ts), then signed out, for the next person. */
async function demoJobPath(page: Page) {
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/jobs');
  const href = await page.getByRole('link', { name: 'Senior AI Engineer' }).getAttribute('href');
  const path = href?.match(/^\/app\/jobs\/[0-9a-f-]{36}/)?.[0];
  if (!path) throw new Error(`no job address in ${href}`);
  await page.context().clearCookies();
  return path;
}

// Rule: apps/web/src/proxy.test.ts.
test('Scenario: signed out, a protected page goes to its own side’s sign-in', async ({ page }) => {
  for (const [path, signInPage] of [
    ['/app', '/sign-in'],
    ['/candidates/me', '/candidates/sign-in'],
  ] as const) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === signInPage && url.searchParams.get('next') === path);
  }
});

// Rule: app/(recruiter)/app/jobs/(job)/[jobId]/layout.test.tsx, tests/integration/src/job-pages.test.ts.
test('Scenario: a hiring owner opening a job they are not granted gets the 403 page', async ({ page }) => {
  const job = await demoJobPath(page);
  await signIn(page, { email: 'hana.owner@example.com' });
  expect((await page.goto(`${job}/candidates`))?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1, name: REFUSED })).toBeVisible();
  expect(await page.title()).not.toContain('Senior AI Engineer');
  await expect(page.locator('body')).not.toContainText(/Senior AI Engineer|Priya Nair/);
});

// Rule: tests/integration/src/job-pages.test.ts, tests/integration/src/mcp.test.ts (row-level security on jobs.job).
test('Scenario: another workspace’s job is not found', async ({ page }) => {
  const job = await demoJobPath(page);
  await signIn(page, { email: 'mira@example.com' });
  expect((await page.goto(`${job}/candidates`))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Job not found' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Senior AI Engineer|Priya Nair/);
});

// Rule: features/shell/domain/navigation.test.ts.
test('Scenario: a screen the role does not have is not found', async ({ page }) => {
  await signIn(page, { email: 'hana.owner@example.com' });
  expect((await page.goto('/app/packs'))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
});

// Rule: app/(ops)/ops/layout.test.tsx.
test('Scenario: a recruiter who is not an operator is refused the console', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });
  expect((await page.goto('/ops'))?.status()).toBe(403);
  await expect(
    page.getByRole('heading', { level: 1, name: 'This area is for Credalent’s platform team.' }),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Demo Hiring Co|Gulf Talent Partners/);
});

// AIV-P2-199 (ADR-029 point 6): an operator whose role may not open a console page. Rule: which role may do what is
// apps/web/src/server/operator.test.ts; this is the one walk of that refusal page, which needs the browser and a session.
test('Scenario: The refusal page: a Support operator opens Master data by URL', async ({ page }) => {
  await onOperatorTeam('rania.k@example.com', 'support');
  await signIn(page, { email: 'rania.k@example.com', fresh: true });
  await expect(page).toHaveURL(/\/ops$/);
  const nav = page.getByRole('navigation', { name: 'Operations' });
  await expect(nav.getByRole('link', { name: 'Workspaces' })).toBeVisible();
  await expect(nav.getByRole('link', { name: /Master data|Scoring quality|Plans/ })).toHaveCount(0);
  // AIV-P2-201: the team pages too, with no name or email in the response (the refusal page below is the same one).
  expect((await page.goto('/ops/team'))?.status()).toBe(403);
  expect((await page.goto('/ops/master-data'))?.status()).toBe(403);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your role on the platform team does not include this page.' }),
  ).toBeVisible();
  // Nothing of the page or the console is in the response.
  await expect(nav).toHaveCount(0);
  await expectAccessible(page);
  const back = page.getByRole('link', { name: 'Back to the console' });
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused({ timeout: 100 });
  }).toPass();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ops$/);
});

// AIV-P2-223: a page inside a section the role may open refuses with a real 403, not a 200 with the refusal in it. Rule:
// app/(ops)/ops/business/pages.test.tsx.
test('Scenario: an Admin operator opens Profit and cash by URL', async ({ page }) => {
  await onOperatorTeam('lina.h@example.com', 'admin');
  await signIn(page, { email: 'lina.h@example.com', fresh: true });
  expect((await page.goto('/ops/business'))?.status()).toBe(200);
  await expect(page.getByRole('link', { name: /Profit and cash|What if/ })).toHaveCount(0);
  expect((await page.goto('/ops/business/profit'))?.status()).toBe(403);
});

// Rule: app/api/files/[id]/link/route.test.ts.
test('Scenario: a route handler without a session answers 401 JSON', async ({ request }) => {
  const response = await request.get('/api/files/0190d4a2-0000-7000-8000-0000000000f1/link', { maxRedirects: 0 });
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ error: 'unauthorized' });
});

// Rule: app/(recruiter)/app/jobs/(job)/[jobId]/ranking/export/route.test.ts.
test('Scenario: a download is refused to a role without it, with no file', async ({ page }) => {
  const job = await demoJobPath(page);
  await signIn(page, { email: 'hana.owner@example.com' });
  // The handler redirects to the 403 page, which the request follows.
  const response = await page.request.get(`${job}/ranking/export`);
  expect(response.status()).toBe(403);
  expect(new URL(response.url()).pathname).toBe('/no-access');
  expect(response.headers()['content-type']).toContain('text/html');
});

// Rule: tests/integration/src/interview-join.test.ts and live-task.test.ts (expired and revoked links open nothing).
test('Scenario: a link that does not work answers 404 and names nobody', async ({ page }) => {
  for (const path of ['/r', '/i', '/share']) {
    expect((await page.goto(`${path}/${DEAD}`))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    // No token in the page text or the title, and no word about whether the link ever existed.
    expect(await page.title()).not.toContain(DEAD);
    await expect(page.locator('body')).not.toContainText(
      new RegExp(`${DEAD}|expired|revoked|never existed|Priya`, 'i'),
    );
  }
});
