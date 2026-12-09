import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-035: "Who is ahead, and how sure are we?" on the ranking, as AP, admin of "Demo" (seed.ts). Figures are read
// from the ranking table on the page, never typed here, so a seed change does not break the spec.
// Deviation from the ticket's Gherkin: the Stage filter offers intake stages only, so "Not yet interviewed" is not a
// choice; the chart is shown to follow the search box instead.
test.use({ viewport: { width: 1280, height: 800 } });

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // The table lists every assessed candidate, however many the seed has: wait for the chart's first point instead.
  const chart = page.getByRole('region', { name: 'Who is ahead, and how sure are we?' });
  await expect(chart.getByRole('img').first()).toBeVisible();
  return { table, chart };
}

/** A candidate's backed score and "up to" bound as the table's row shows them. */
async function figures(table: ReturnType<Page['getByRole']>, name: string) {
  const text = await table.getByRole('row').filter({ hasText: name }).first().innerText();
  // "68 of 100" then "up to 84 if claims hold".
  const found = /(\d+) of 100\s*up to (\d+)/.exec(text);
  if (!found) throw new Error(`no score and bound in the row of ${name}`);
  return { backed: found[1] ?? '', bound: found[2] ?? '' };
}

test('Scenario: Sara on the chart, with an accessible point', async ({ page }) => {
  const { table, chart } = await openRanking(page);
  const { backed, bound } = await figures(table, 'Sara Al Qahtani');
  const dot = chart.getByRole('img', {
    name: `Sara Al Qahtani, ${backed}, up to ${bound} if claims hold, Round 1 complete`,
  });
  await expect(dot).toBeVisible();
  await expect(dot.locator('line[stroke-dasharray]')).toHaveCount(1);
  await expect(chart.getByText('Left to right is the interview process.')).toBeVisible();
  // Keyboard path: from the table's search box, Shift+Tab walks back through the chart's stops to Sara's point.
  await page.getByRole('searchbox', { name: 'Search candidates' }).focus();
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press('Shift+Tab');
    reached = await dot.evaluate((g) => g === document.activeElement);
  }
  expect(reached, 'Shift+Tab reaches Sara in the chart').toBe(true);
  await expect(
    chart.getByRole('row', { name: new RegExp(`^Sara Al Qahtani Round 1 complete ${backed} up to ${bound}`) }),
  ).toHaveCount(1);
});

test('Scenario: Filters apply to the chart', async ({ page }) => {
  const { chart } = await openRanking(page);
  const dots = chart.getByRole('img', { name: /if claims hold/ });
  await expect(dots).not.toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('Sara');
  await expect(dots).toHaveCount(1);
  await expect(dots.first()).toHaveAccessibleName(/^Sara Al Qahtani, /);
  // No one matches: the chart says so instead of drawing empty axes.
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('Nobody Called This');
  await expect(chart.getByText('No candidates match these filters.')).toBeVisible();
  await expect(chart.locator('svg')).toHaveCount(0);
});

test('Scenario: No candidates', async ({ page }) => {
  // A job with an approved rubric whose only applicant is not assessed (its own workspace, synthetic): the table says
  // so, and the chart says "No one assessed yet" with no axes, never "No candidates match these filters".
  const email = `ayesha+stagechart-${Date.now()}@example.com`;
  const { jobId } = await jobWithInterview(await approvedWorkspace(email, 'Stage chart empty'), {
    title: 'Senior AI Engineer',
    candidate: 'Arjun Menon',
  });
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const chart = page.getByRole('region', { name: 'Who is ahead, and how sure are we?' });
  await expect(chart.getByText('No one assessed yet')).toBeVisible();
  await expect(chart.locator('svg')).toHaveCount(0);
  await expect(page.getByText('No candidates match these filters.')).toHaveCount(0);
});

test('Scenario: Neutral colours', async ({ page }) => {
  const { chart } = await openRanking(page);
  const fills = await chart.locator('circle').evaluateAll((all) => all.map((c) => getComputedStyle(c).fill));
  expect(fills.length).toBeGreaterThan(0);
  // Every dot is the one ink colour: nothing is tinted by its score.
  expect(new Set(fills).size).toBe(1);
});

for (const theme of themes) {
  test(`axe on the ranking (${theme}, reduced motion)`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRanking(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
  });

  // The snapshot is of the dev page's fixed synthetic rows (app/dev/stage-chart): the seeded job's scores move with the
  // specs that re-assess it, so a snapshot of it would differ from shard to shard.
  test(`the snapshot (${theme}, reduced motion)`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dev/stage-chart');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const chart = page.getByRole('region', { name: 'Who is ahead, and how sure are we?' });
    await expect(chart.getByRole('img').first()).toBeVisible({ timeout: 60_000 });
    await expectAccessible(page);
    await expect(chart).toHaveScreenshot(`stage-chart-${theme}.png`);
  });
}
