import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, primaryButtons, themes, volatile } from './gallery.ts';

// AIV-P1-263, AIV-P1-510: Results in Simple mode, laid out as R-Ranking 5.1, on the seeded Senior AI Engineer job, as AP, admin of "Demo"
// (seed.ts). The thresholds and tie rules are unit-tested (features/ranking/domain/simple.test.ts) and the page's
// scenarios component-tested (Ranking.test.tsx); this spec proves them in the browser: the keyboard path, axe in both
// themes, and that no candidate name reaches a URL. Synthetic cast only.
const AP = 'ap@example.com';

async function openResults(page: Page) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  return page.getByRole('table', { name: 'Ranked candidates' });
}

test('Scenario: the head, the Kpis and everyone highest first, with no verdict word', async ({ page }) => {
  await signIn(page, { email: AP });
  await openResults(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Who is ahead, and how sure are we?' })).toBeVisible();
  await expect(page.getByText('Senior AI Engineer · Ranked by the score that is backed by evidence.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Who needs one more piece of evidence?' })).toBeVisible();
  await expect(page.getByText('get_ranking', { exact: true })).toBeVisible();
  await expect(page.getByText('choose_for_interview', { exact: true })).toBeVisible();
  const counts = page.getByRole('region', { name: 'At a glance' });
  await expect(counts).toContainText('Candidates assessed8of 9');
  // The seed has nine applicants for this job, one not assessed yet: the Kpi states that basis; the table lists the 8.
  // Sara alone: her checked repository verifies most of her match; the others' matches are too small (seed.ts).
  await expect(counts).toContainText('Ready to interview1');
  await expect(counts).toContainText('Open claims');
  await expect(counts).toContainText('How sure are we');
  // AGENTS.md 1.7: every figure with its basis.
  await expect(counts.getByText('Observed', { exact: true })).toHaveCount(4);
  const ranked = page.getByRole('region', { name: 'Ranked candidates' });
  await expect(ranked.getByRole('heading', { level: 3 }).first()).toHaveText('Sara Al Qahtani');
  // Sara is strictly ahead of Arjun: she is the top pick, named in words with an ink outline.
  await expect(ranked.getByText('#1 · Top pick')).toBeVisible();
  // AIV-P1-328: one notation, "N of 100", never "N%" or "best"; the ring's solid part is the backed score only.
  const sara = await seededScore('Sara Al Qahtani');
  await expect(
    ranked.getByRole('img', { name: `${sara.backed} of 100 backed by evidence · up to ${sara.upTo} if claims hold` }),
  ).toBeVisible();
  // Lower-ranked candidates stay listed: all 8 assessed, those needing evidence included (AGENTS.md 1.5).
  await expect(ranked.getByRole('heading', { level: 3 })).toHaveCount(8);
  await expect(ranked.getByText('Needs evidence').first()).toBeVisible();
  // AIV-P1-322: one count, 8, for the heading, the "All" filter, "Select all" and the footer.
  await expect(page.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'All 8' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select all 8 shown' })).toBeVisible();
  await expect(page.getByText(/^Showing 8 of 8$/)).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/\d%\s?match|% best/);
  await expect(page.getByText(/Unlikely fit/)).toHaveCount(0);
  // AIV-P1-332 "One primary button": the head's "Request evidence"; "Compare top 3" and every row action are secondary.
  await expect(primaryButtons(page)).toHaveText(['Request evidence']);
});

test('Scenario: a bucket narrows the list, keeps each rank, and "All" brings everyone back', async ({ page }) => {
  await signIn(page, { email: AP });
  const table = await openResults(page);
  const rows = table.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(rows).toHaveCount(8);
  // One Tab stop; the arrow keys move and select (All, Interview, Verify first, …), wrapping at the ends.
  await page.getByRole('radio', { name: /^All/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: /^Interview/ })).toBeChecked();
  // Sara alone (seed.ts).
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText('1Sara Al Qahtani');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: /^Verify first/ })).toBeChecked();
  // Nobody is in it on the seeded job: no row is a candidate's.
  for (const name of ['Sara', 'Arjun', 'Tarek', 'Huda', 'Maria', 'Daniel', 'Priya', 'Omar'])
    await expect(table).not.toContainText(name);
  await expect(page.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: /^Needs evidence/ })).toBeChecked();
  // Each keeps their overall rank: Arjun is #2, after Sara, who is not in this bucket.
  await expect(rows.nth(0)).toContainText('2Arjun Menon');
  for (const row of await rows.all()) await expect(row).toContainText('Needs evidence');
  await page.keyboard.press('ArrowRight');
  await expect(rows).toHaveCount(8);
});

test('Scenario: a row opens by keyboard, "Show competencies" opens it too, and no URL carries a name', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  const table = await openResults(page);
  const ranked = page.getByRole('region', { name: 'Ranked candidates' });
  const toggle = ranked.getByRole('button', { name: 'Show details, Sara Al Qahtani' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(ranked.getByText('Strongest evidence').first()).toBeVisible();
  await expect(ranked.getByRole('link', { name: 'Open profile, Sara Al Qahtani' })).toBeVisible();
  // AIV-P1-332: "Show competencies" is in the row's "More actions" menu, an icon button whose tooltip names it.
  const menu = table.getByRole('button', { name: 'More actions for Arjun Menon' });
  // Focused before React listens, or while the page settles, the tooltip never opens: refocus (as gallery.spec does).
  await hydrated(menu);
  await expect(async () => {
    await menu.blur();
    await menu.focus();
    await expect(page.getByRole('tooltip')).toContainText('More actions: Show competencies', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await table.getByRole('button', { name: 'Show Arjun Menon’s competencies' }).focus();
  await page.keyboard.press('Enter');
  // One open at a time: Arjun's row now, Sara's closed.
  await expect(ranked.getByRole('button', { name: 'Show details, Arjun Menon' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  // The menu closed and focus is back on its button.
  await expect(menu).toBeFocused();
  // Each skill bar is named in words: backed, from the CV and the need.
  await expect(ranked.getByRole('img', { name: /: \d backed, .*need \d$/ }).first()).toBeVisible();
  for (const href of await page.getByRole('link').evaluateAll((links) => links.map((l) => l.getAttribute('href'))))
    expect(href ?? '').not.toMatch(/Sara|Arjun|Menon|Qahtani/);
});

test('Scenario: "Invite to interview" changes nothing until a person confirms', async ({ page }) => {
  await signIn(page, { email: AP });
  await openResults(page);
  const ranked = page.getByRole('region', { name: 'Ranked candidates' });
  await ranked.getByRole('button', { name: 'Show details, Huda Al Mansoori' }).click();
  await ranked.getByRole('button', { name: 'Invite to interview, Huda Al Mansoori' }).click();
  const note = page.getByRole('region', { name: /^Preview: / });
  await expect(note).toBeVisible();
  await expect(note).toContainText('Nothing changes until you confirm.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(note).toBeHidden();
  // Nothing changed: Huda is still in her Round 1, after a reload too.
  await page.reload();
  const huda = page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('row')
    .filter({ hasText: 'Huda Al Mansoori' });
  await expect(huda).toContainText('Huda Al MansooriRound 1');
});

for (const theme of themes) {
  test(`axe passes on the ranking, a row open (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openResults(page);
    await page
      .getByRole('region', { name: 'Ranked candidates' })
      .getByRole('button', { name: 'Show details, Sara Al Qahtani' })
      .click();
    // Credalent Blue: every row's closed panel stays in the page, hidden; only the opened row's shows.
    await expect(page.getByText('Strongest evidence').filter({ visible: true })).toBeVisible();
    await expectAccessible(page);
  });
}

for (const theme of themes) {
  test(`the ranking against the artboard (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openResults(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Who is ahead, and how sure are we?' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Counts move with what other specs on the shared Demo do.
    await expect(page).toHaveScreenshot(`ranking-${theme}.png`, {
      fullPage: true,
      mask: [...volatile(page), page.getByRole('region', { name: 'At a glance' })],
    });
  });
}
