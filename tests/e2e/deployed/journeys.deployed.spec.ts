import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { jobBase } from './steps.ts';

// AIV-P2-034: a walk over the J0 to J4 recruiter screens on a deployed environment, read-only. The session comes from
// sign-in.setup.ts. It checks that each screen loads (an ok response, no "not found" page) and passes axe in light and
// dark; it does not run the journeys' steps (docs/runbooks/pilot-gate-run.md). It finds a job, a candidate and an
// interview on the seeded workspace's own lists, so no names or ids are assumed.

/** Opens `path`, failing on an error response or the not-found page, so a wrong link cannot pass axe on a 404. */
async function open(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.ok(), `${path} answered ${response?.status()}`).toBe(true);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' }), `${path}`).toHaveCount(0);
}

/** The first row link on the list at `listPath` whose href is `prefix` plus an id (never `prefix` + `new`). */
async function firstHref(page: Page, listPath: string, prefix: string) {
  await open(page, listPath);
  const link = page.locator(`main a[href^="${prefix}"]:not([href$="/new"])`).first();
  await expect(link, `${listPath} lists nothing: is the dev workspace seeded?`).toBeVisible();
  return (await link.getAttribute('href')) ?? '';
}

/** Axe on the settled page; only serious and critical violations fail (the gate's wording). */
async function expectNoSeriousViolations(page: Page, path: string, theme: string) {
  await open(page, path);
  // The choice is saved by a request the page makes; a pass that ran in the other theme would prove nothing.
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).exclude('nextjs-portal').analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => ({ path, id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
}

test('J0 to J4 screens on a deployed environment load and are axe clean in light and dark @deployed', async ({
  page,
}) => {
  // The toggle's name follows the resolved theme, so start from a known system theme: light.
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });

  const job = jobBase(await firstHref(page, '/app/jobs', '/app/jobs/'));
  const candidate = await firstHref(page, '/app/candidates', '/app/candidates/');
  const interview = await firstHref(page, '/app/interviews?show=list', '/app/interviews/');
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
    '/app/value',
  ];

  // Dark first: from the system's light, the toggle offers dark, then light (an explicit choice sets data-theme).
  for (const theme of ['dark', 'light'] as const) {
    await open(page, '/app');
    await page.getByRole('button', { name: `Switch to ${theme} theme` }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The toggle saves the choice in a cookie by a request; navigating before it lands would drop the theme.
    await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === 'theme')?.value).toBe(theme);
    for (const path of screens) await expectNoSeriousViolations(page, path, theme);
  }

  // J0: the desk greets the recruiter, and signing out lands on the sign-in page.
  await open(page, '/app');
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  // Sign-out ends our session, then goes to the tenant's logout page, which may stop there for a confirmation: the
  // intermediate page is not asserted, the end state is (nothing signed in, so /app sends the browser to sign-in).
  const appOrigin = new URL(page.url()).origin;
  // shortcut: the tenant's own logout page is not asserted: with a logout_hint (AIV-P1-701) it should return by itself, but
  // only once the app registration issues the claim (owner step, unverified in External ID).
  const logout = page.waitForRequest((request) => /\/logout\?/.test(request.url()));
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('button', { name: 'Sign out' })
    .click({ noWaitAfter: true });
  const url = new URL((await logout).url());
  // The tenant is asked to come back to our sign-in page (the address must be registered on the app registration).
  expect(url.origin).not.toBe(appOrigin);
  expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${appOrigin}/sign-in`);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/sign-in(\?|$)/);
});
