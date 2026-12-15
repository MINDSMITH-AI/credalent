import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP } from './demo.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-035: "Who is ahead at each stage" (AIV-P1-510; once "Who is ahead, and how sure are we?") on the ranking, as AP, admin of "Demo" (seed.ts). Figures are read
// from the ranking table on the page, never typed here, so a seed change does not break the spec. Since the ranking
// redesign (15 Dec 2026) the chart is behind "Compare by interview stage", shown once someone has completed a round.
// Deviation from the ticket's Gherkin: the Stage filter offers intake stages only, so "Not yet interviewed" is not a
// choice; the chart is shown to follow the search box instead.
test.use({ viewport: { width: 1280, height: 800 } });

async function openRanking(page: Page) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // Sara has completed Round 1 (seed.ts), so the comparison is offered, closed until opened.
  await page.getByText('Compare by interview stage').click();
  // The table lists every assessed candidate, however many the seed has: wait for the chart's first point instead.
  const chart = page.getByRole('region', { name: 'Who is ahead at each stage' });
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
  // An open claim is the hatched range above the dot (AIV-P1-530).
  await expect(dot.locator('rect[data-part="claimed"]')).toHaveCount(1);
  await expectAccessible(page);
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
  await expect(chart.getByText('No one to chart with these filters.')).toBeVisible();
  await expect(chart.locator('svg')).toHaveCount(0);
});

test('Scenario: No candidates', async ({ page }) => {
  // A job with an approved rubric whose only applicant is not assessed (its own workspace, synthetic): the table says
  // so, and no chart is drawn, never "No candidates match these filters".
  const email = `ayesha+stagechart-${Date.now()}@example.com`;
  const { jobId } = await jobWithInterview(await approvedWorkspace(email, 'Stage chart empty'), {
    title: 'Senior AI Engineer',
    candidate: 'Arjun Menon',
  });
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page.getByText('No one is assessed for this job yet.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Who is ahead at each stage' })).toHaveCount(0);
  await expect(page.getByText('Compare by interview stage')).toHaveCount(0);
  await expect(page.getByText('No candidates match these filters.')).toHaveCount(0);
});
