import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// AIV-P2-034: J0 to J4 on a deployed environment, read-only. It signs in through the real Entra tenant as the synthetic
// recruiter named by E2E_RECRUITER_EMAIL and E2E_RECRUITER_PASSWORD, finds a job, a candidate and an interview on the
// seeded workspace's own screens (no names or ids assumed), and runs axe on each screen in light and dark. The write
// journeys (create a job, approve a rubric, record a decision) need the harness database and run in CI instead:
// docs/runbooks/pilot-gate-run.md.
// shortcut: the Microsoft sign-in page is driven by role and label and has not met the live tenant yet; fix the
// locators in signInWithEntra on the first run if the page differs.

const email = process.env['E2E_RECRUITER_EMAIL'];
const password = process.env['E2E_RECRUITER_PASSWORD'];

async function signInWithEntra(page: Page) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('textbox', { name: /email/i }).fill(email ?? '');
  await page.getByRole('button', { name: /^(next|continue)$/i }).click();
  await page.getByLabel(/password/i).fill(password ?? '');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  // "Stay signed in?" appears only for some tenant settings.
  await page
    .getByRole('button', { name: /^no$/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForURL(/\/app(\/|$)/, { timeout: 60_000 });
}

/** The first link on the page into `prefix` (e.g. a job), so no seeded name is assumed. */
async function firstHref(page: Page, listPath: string, prefix: string) {
  await page.goto(listPath);
  const link = page.locator(`main a[href^="${prefix}"]`).first();
  await expect(link, `${listPath} lists nothing: is the dev workspace seeded?`).toBeVisible();
  return (await link.getAttribute('href')) ?? '';
}

/** Axe on the settled page; only serious and critical violations fail (the gate's wording). */
async function expectNoSeriousViolations(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).exclude('nextjs-portal').analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => ({ path, id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
}

test('J0 to J4 screens on a deployed environment are reachable and axe clean in light and dark', async ({ page }) => {
  test.skip(!email || !password, 'E2E_RECRUITER_EMAIL and E2E_RECRUITER_PASSWORD are not set');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInWithEntra(page);

  const job = await firstHref(page, '/app/jobs', '/app/jobs/');
  const candidate = await firstHref(page, '/app/candidates', '/app/candidates/');
  const interview = await firstHref(page, '/app/interviews', '/app/interviews/');
  const screens = [
    '/app', // J0 and J4: My desk
    '/app/jobs', // J1
    job,
    `${job}/rubric`,
    `${job}/description`,
    '/app/inbox', // J2
    `${job}/candidates`,
    `${job}/evidence`,
    candidate,
    '/app/interviews', // J3
    interview,
    `${job}/interviews`,
    `${job}/pack`,
    '/app/packs',
    '/app/candidates', // J4
    '/app/pool',
    '/app/value',
  ];

  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/app');
    if ((await page.locator('html').getAttribute('data-theme')) !== theme) {
      await page.getByRole('button', { name: `Switch to ${theme} theme` }).click();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const path of screens) await expectNoSeriousViolations(page, path);
  }

  // J0: signing out lands on the sign-in page.
  await page.goto('/app');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
