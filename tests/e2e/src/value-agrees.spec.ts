import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';

// AIV-P1-326: the Value dashboard tells the same story as Jobs, Interviews and My desk, over the seeded "Demo"
// workspace (tests/e2e/seed.ts), where Daniel Novak is In progress in Round 1 of Senior AI Engineer. Reads only: it
// changes nothing, so it holds whichever specs ran before it. The per-workspace read is proven on PostgreSQL
// (tests/integration/src/insights.test.ts, "Another workspace").
const AP = 'ap@example.com';

const northStar = (page: Page) => page.getByRole('region', { name: /Interviews per hire/ });

/** The Jobs list's "People with evidence" figure, from each active card's "People with evidence: 3 of 11" line, summed. */
async function evidenceFoundOnJobs(page: Page) {
  await page.goto('/app/jobs');
  await expect(page.getByRole('article').first()).toBeVisible();
  const cells = await page
    .getByRole('article')
    .getByText(/^People with evidence: \d+ of \d+$/)
    .allTextContents()
    .then((all) => all.map((text) => text.replace('People with evidence: ', '')));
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
  // Scenario: People with evidence means one thing: the Jobs list's "N of M", Observed.
  const evidence = page
    .getByRole('region', { name: 'Supporting metrics' })
    .locator('div.rounded-card')
    .filter({ has: page.getByText('People with evidence', { exact: true }) });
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
