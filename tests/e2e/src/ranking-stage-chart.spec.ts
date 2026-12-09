import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-035: "Who is ahead, and how sure are we?" on the ranking, as AP, admin of "Demo" (seed.ts). Figures are read
// from the ranking table on the page, never typed here, so a seed change does not break the spec.
// Deviation from the ticket's Gherkin: the Stage filter offers intake stages only, so "Not yet interviewed" is not a
// choice; the chart is shown to follow the search box and the Stage filter instead.
test.use({ viewport: { width: 1280, height: 800 } });

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Senior AI Engineer: Ranking · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(8);
  return { table, chart: page.getByRole('region', { name: 'Who is ahead, and how sure are we?' }) };
}

/** A candidate's backed score and "up to" bound as the table's row shows them. */
async function figures(table: ReturnType<Page['getByRole']>, name: string) {
  const text = await table.getByRole('row').filter({ hasText: name }).first().innerText();
  const found = /(\d+)\s*%?\s*up to (\d+)/.exec(text);
  if (!found) throw new Error(`no score in the row of ${name}`);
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
  // Keyboard path: Tab from the chart's heading reaches the point, with a visible focus ring.
  await chart.getByRole('heading', { name: 'Who is ahead, and how sure are we?' }).click();
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(dot).toBeFocused({ timeout: 250 });
  }).toPass();
  expect(await dot.evaluate((g) => getComputedStyle(g).outlineStyle)).not.toBe('none');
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

test('Scenario: Neutral colours', async ({ page }) => {
  const { chart } = await openRanking(page);
  const fills = await chart.locator('circle').evaluateAll((all) => all.map((c) => getComputedStyle(c).fill));
  expect(fills.length).toBeGreaterThan(0);
  // Every dot is the one ink colour: nothing is tinted by its score.
  expect(new Set(fills).size).toBe(1);
});

test('Scenario: Stage filter narrows the chart', async ({ page }) => {
  const { table, chart } = await openRanking(page);
  const dots = chart.getByRole('img', { name: /if claims hold|no open claims/ });
  const stage = page.getByRole('combobox', { name: /Stage/ });
  const options = await stage.locator('option').allTextContents();
  await stage.selectOption({ index: 1 });
  // The chart draws the filtered, scored rows (at most seven), the same people the table lists.
  const listed = await table.getByRole('checkbox', { name: /^Select / }).count();
  await expect(dots).toHaveCount(Math.min(listed, 7));
  expect(options.length).toBeGreaterThan(1);
});

for (const theme of themes) {
  test(`axe and the snapshot (${theme}, reduced motion)`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { chart } = await openRanking(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await expect(chart).toHaveScreenshot(`stage-chart-${theme}.png`);
  });
}
