import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-326: the Value dashboard tells the same story as Jobs, Interviews and My desk, over the seeded "Demo"
// workspace (tests/e2e/seed.ts), where Daniel Novak is In progress in Round 1 of Senior AI Engineer. Reads only: it
// changes nothing, so it holds whichever specs ran before it. The per-workspace read is proven on PostgreSQL
// (tests/integration/src/insights.test.ts, "Another workspace").
const AP = 'ap@example.com';

const northStar = (page: Page) => page.getByRole('region', { name: /Interviews per completed hire/ });

/** The Jobs list's "Evidence found" cells ("5 of 8"), summed over the open jobs. */
async function evidenceFoundOnJobs(page: Page) {
  await page.goto('/app/jobs');
  const table = page.getByRole('table', { name: 'Jobs' });
  await expect(table.getByRole('columnheader', { name: /^Evidence found/ })).toBeVisible();
  // The Evidence found column only, by its header's place.
  const cells = await table.evaluate((t) => {
    const headers = [...t.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '');
    const at = headers.findIndex((h) => h.startsWith('Evidence found'));
    return [...t.querySelectorAll('tbody tr')].map((tr) => tr.children[at]?.textContent?.trim() ?? '');
  });
  return cells
    .map((text) => /^(\d+) of (\d+)$/.exec(text))
    .filter((m) => m !== null)
    .reduce((sum, m) => ({ n: sum.n + Number(m[1]), of: sum.of + Number(m[2]) }), { n: 0, of: 0 });
}

test('Scenarios: Value agrees with Interviews, Jobs and My desk', async ({ page }) => {
  await signIn(page, { email: AP });

  // Interviews: Daniel Novak is under way in Round 1.
  await page.goto('/app/interviews?show=list');
  await expect(
    page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('cell', { name: 'In progress' }),
  ).toBeVisible();

  const found = await evidenceFoundOnJobs(page);
  expect(found.of).toBeGreaterThan(0);

  await page.goto('/app');
  await expect(page.getByRole('region', { name: 'What needs you today' })).toBeVisible({ timeout: 15_000 });
  const desk = await page.getByRole('region', { name: 'What needs you today' }).getByRole('listitem').allTextContents();
  expect(desk.length).toBeGreaterThan(0);

  await page.goto('/app/value');
  await expect(page.getByRole('heading', { level: 1, name: 'Value dashboard' })).toBeVisible();
  // Scenario: Projection note follows real interview state.
  await expect(northStar(page)).not.toContainText('No interview rounds are under way yet');
  await expect(northStar(page)).toContainText(/It rests on \d+ interviews?|Interviews are under way on \d+ jobs?/);
  // The projection row carries its basis marker (Projection, or Not yet available before it is counted).
  const projection = northStar(page)
    .locator('div.grid')
    .filter({ has: page.getByText('Projection', { exact: true }) })
    .first();
  await expect(projection).toHaveText(/^Projection.*(Projection|Not yet available)$/);
  // Scenario: Evidence found means one thing: the Jobs list's "N of M", Observed.
  const evidence = page
    .getByRole('region', { name: 'Supporting metrics' })
    .locator('div.rounded-card')
    .filter({ has: page.getByText('Evidence found', { exact: true }) });
  await expect(evidence).toContainText(`${found.n} of ${found.of}`);
  await expect(evidence).toContainText('Observed');
  // Scenario: Decisions list matches the Desk: the same cards, from the same source.
  await expect(page.getByRole('region', { name: 'Needs a human decision' }).getByRole('listitem')).toHaveText(desk);
  // One region: the desk's cards render embedded, with no "What needs you today" region of their own.
  await expect(page.getByRole('region', { name: 'What needs you today' })).toHaveCount(0);
  // Scenario: Active jobs table is gone.
  await expect(page.getByRole('region', { name: 'Active jobs' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'See all jobs' })).toHaveAttribute('href', '/app/jobs');
  // Scenario: No duplicate or contradictory metrics.
  await expect(page.getByText(/~\d|or more/)).toHaveCount(0);
});

for (const theme of themes)
  test(`axe and keyboard on the Value dashboard's decisions (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await page.goto('/app/value');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const decisions = page.getByRole('region', { name: 'Needs a human decision' });
    await expect(decisions.getByRole('listitem').first()).toBeVisible();
    await expectAccessible(page);
    // The first card's action is reached by Tab with a visible focus ring.
    const first = decisions.getByRole('link').first();
    await page.getByRole('heading', { level: 2, name: 'Needs a human decision' }).click();
    for (let i = 0; i < 20 && !(await first.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    expect(await first.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  });
