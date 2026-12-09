import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, primaryButtons, themes } from './gallery.ts';

// AIV-P1-263: Results in Simple mode (board S.3) on the seeded Senior AI Engineer job, as AP, admin of "Demo"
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

test('Scenario: the counts, the top 3 and everyone highest first, with no verdict word', async ({ page }) => {
  await signIn(page, { email: AP });
  await openResults(page);
  const counts = page.getByRole('region', { name: 'At a glance' });
  await expect(counts).toContainText('CVs analysed8');
  await expect(counts).toContainText('Ready to interview0');
  // Sara, Arjun and Huda: strong matches with little of them independently checked (seed.ts).
  await expect(counts).toContainText('Verify first3');
  // AIV-P1-328: one notation, "68 of 100", never "68%" or "best".
  await expect(counts).toContainText('Highest score68 of 100');
  const top = page.getByRole('region', { name: 'Your top 3' });
  await expect(top.getByRole('heading', { level: 3 })).toHaveText([
    'Sara Al Qahtani',
    'Arjun Menon',
    'Huda Al Mansoori',
  ]);
  // Sara (68) is strictly ahead of Arjun (64): she is the top pick, named in words beside the highlight.
  await expect(top.getByText('#1 · Top pick')).toBeVisible();
  await expect(top.getByRole('img', { name: '68 of 100 backed by evidence · up to 84 if claims hold' })).toBeVisible();
  // AIV-P1-322: one count, 8, for the heading, the "All" filter, "Select all" and the footer.
  await expect(page.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'All 8' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select all 8 shown' })).toBeVisible();
  await expect(page.getByText(/^Showing 8 of 8\./)).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/\d%\s?match|% best/);
  await expect(page.getByText(/Unlikely fit/)).toHaveCount(0);
  // AIV-P1-332 "One primary button": "Compare top 3"; every "Invite to interview" is secondary.
  await expect(primaryButtons(page)).toHaveText(['Compare top 3']);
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
  // Nobody is in it on the seeded job: no row is a candidate's.
  await expect(table).not.toContainText('Verify first');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: /^Verify first/ })).toBeChecked();
  // Each keeps their overall rank. Tarek, with no evidence, is not yet scored and in Needs evidence (AIV-P1-325).
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('1Sara Al Qahtani');
  await expect(rows.nth(1)).toContainText('2Arjun Menon');
  await expect(rows.nth(2)).toContainText('3Huda Al Mansoori');
  // AIV-P1-322 "A filtered view says what is hidden": the footer says so, the other counts stay at 8.
  await expect(page.getByText(/^Showing 3 of 8\./)).toBeVisible();
  await expect(page.getByRole('heading', { name: '8 assessed for this job, highest first' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: /^Needs evidence/ })).toBeChecked();
  for (const row of await rows.all()) await expect(row).toContainText('Needs evidence');
  await page.keyboard.press('ArrowRight');
  await expect(rows).toHaveCount(8);
});

test('Scenario: the side panel follows the keyboard, and no URL carries a name', async ({ page }) => {
  await signIn(page, { email: AP });
  const table = await openResults(page);
  const panel = page.getByRole('region', { name: 'Selected' });
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText('Sara Al Qahtani');
  // AIV-P1-332: "Show competencies" is in the row's "More actions" menu, an icon button whose tooltip names it.
  const menu = table.getByRole('button', { name: 'More actions for Arjun Menon' });
  await menu.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await expect(page.getByRole('tooltip')).toContainText('Show competencies');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await table.getByRole('button', { name: 'Show Arjun Menon’s competencies' }).focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText('Arjun Menon');
  await expect(panel).toContainText('#2 of 5'); // ranked among the five with a score (AIV-P1-325)
  // The menu closed and focus is back on its button.
  await expect(menu).toBeFocused();
  // Each skill bar is named in words: backed, from the CV and the need.
  await expect(panel.getByRole('img', { name: /: \d backed, .*need \d$/ }).first()).toBeVisible();
  // Each dot names itself; those with no verified figure yet are counted, never silently left out.
  const chart = page.getByRole('region', { name: 'Match against evidence' });
  await expect(
    chart.getByRole('img', { name: /^Arjun Menon: 64 of 100 backed by evidence, \d+% verified$/ }),
  ).toBeVisible();
  // Everyone with a score has a verified share (seed.ts); those with no evidence are not scored (AIV-P1-325).
  await expect(chart).not.toContainText('not plotted');
  // AIV-P1-385: first names on the dots, each dot a keyboard stop, the zones explained, the top-3 rule stated.
  const dot = chart.getByRole('img', { name: /^Arjun Menon: 64 of 100/ });
  await expect(dot).toContainText('Arjun');
  await dot.focus();
  await expect(dot).toBeFocused();
  await expect(chart).toContainText('Interview now: a score of 70 or more');
  await expect(chart).toContainText('Filled dots are your top 3 with a score.');
  // The same figures as a table, opened by keyboard.
  await chart.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(chart.getByRole('row', { name: /Sara Al Qahtani.*68 of 100.*0%/ })).toBeVisible();
  for (const href of await page.getByRole('link').evaluateAll((links) => links.map((l) => l.getAttribute('href'))))
    expect(href ?? '').not.toMatch(/Sara|Arjun|Menon|Qahtani/);
});

test('Scenario: "Invite to interview" changes nothing until a person confirms', async ({ page }) => {
  await signIn(page, { email: AP });
  await openResults(page);
  await page
    .getByRole('region', { name: 'Your top 3' })
    .getByRole('button', { name: 'Invite to interview, Huda Al Mansoori' })
    .click();
  const note = page.getByText('Nothing changes until you confirm.');
  await expect(note).toBeVisible();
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

// AIV-P1-332 "A state change is previewed": a row's next step opens its preview, by keyboard, and nothing changes.
test('Scenario: A row’s next step opens its preview and changes nothing until a person confirms', async ({ page }) => {
  await signIn(page, { email: AP });
  const table = await openResults(page);
  const step = table.getByRole('button', { name: /^(Invite to interview|Request evidence), Tarek Mansour$/ });
  await expect(async () => {
    await step.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: /^Preview: / })).toBeVisible({ timeout: 2000 });
  }).toPass();
  const preview = page.getByRole('region', { name: /^Preview: / });
  await expect(preview).toContainText(/Nothing changes until you confirm|Not sent yet/);
  await expect(primaryButtons(page).filter({ hasText: 'Compare top 3' })).toHaveCount(0);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
  await expect(table.getByRole('row').filter({ hasText: 'Tarek Mansour' })).toContainText('Tarek MansourNew');
});

for (const theme of themes) {
  test(`axe passes on Simple mode Results (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openResults(page);
    const chart = page.getByRole('region', { name: 'Match against evidence' });
    await expect(chart.getByRole('img').first()).toBeVisible();
    // With the table alternative open, so axe reads the dots, the zones and the table in this theme.
    await chart.locator('summary').click();
    await expect(chart.getByRole('table')).toBeVisible();
    await expectAccessible(page);
  });
}
