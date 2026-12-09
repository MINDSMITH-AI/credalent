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
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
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
  // Keyboard path: from the chart's scroll area, Tab reaches the point (named as the chart names it).
  await chart.getByRole('region', { name: /^Chart, scrolls sideways/ }).focus();
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await dot.evaluate((g) => g === document.activeElement);
  }
  expect(reached, 'Tab reaches Sara in the chart').toBe(true);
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
  // Every matching row in the table, so its scored rows are what the chart should draw (the first seven, in rank order).
  const showAll = page.getByRole('button', { name: /^Show all/ });
  if (await showAll.count()) await showAll.click();
  const dotNames = async () =>
    (
      await chart
        .getByRole('img', { name: /, (up to|no open claims)/ })
        .evaluateAll((all) => all.map((g) => g.getAttribute('aria-label') ?? ''))
    ).map((label) => label.split(', ')[0] ?? '');
  const scoredRows = async () => {
    const rows = await table
      .getByRole('row')
      .filter({ has: page.getByRole('checkbox', { name: /^Select (?!all)/ }) })
      .all();
    const names: string[] = [];
    for (const row of rows) {
      if (!/up to \d+/.test(await row.innerText())) continue;
      names.push((await row.getByRole('link').first().innerText()).trim());
    }
    return names.slice(0, 7);
  };
  const stage = page.getByRole('combobox', { name: /Stage/ });
  const before = await scoredRows();
  await expect.poll(dotNames).toEqual(before);
  const options = await stage.locator('option').allTextContents();
  expect(options.length).toBeGreaterThan(1);
  // Every seeded row shares one intake stage, so a Stage option keeps the chart equal to the table's scored rows;
  // the search box narrows it, and the chart follows that the same way.
  for (const option of options.slice(1)) {
    await stage.selectOption({ label: option });
    await expect.poll(dotNames, { message: `chart follows Stage: ${option}` }).toEqual(await scoredRows());
  }
  await stage.selectOption({ index: 0 });
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill(before[0]?.split(' ')[0] ?? '');
  await expect.poll(dotNames).toEqual(await scoredRows());
  expect((await dotNames()).length).toBeLessThan(before.length);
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
