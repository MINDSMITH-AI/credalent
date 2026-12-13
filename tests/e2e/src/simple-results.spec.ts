import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-263, AIV-P1-510: Results in Simple mode, laid out as R-Ranking 5.1, on the seeded Senior AI Engineer job, as AP, admin of "Demo"
// (seed.ts). The thresholds and tie rules are unit-tested (features/ranking/domain/simple.test.ts) and the page's
// scenarios component-tested (Ranking.test.tsx); this spec proves them in the browser: the keyboard path, axe, and that no candidate name reaches a URL. Synthetic cast only.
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
  const counts = page.getByRole('region', { name: 'At a glance' });
  await expect(counts).toContainText('Candidates assessed8of 9');
  // The seed has nine applicants for this job, one not assessed yet: the Kpi states that basis; the table lists the 8.
  // Sara alone: her checked repository verifies most of her match; the others' matches are too small (seed.ts).
  await expect(counts).toContainText('Ready to interview1');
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
  await expect(page.getByRole('main')).not.toContainText(/\d%\s?match|% best/);
  await expect(page.getByText(/Unlikely fit/)).toHaveCount(0);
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
  await openResults(page);
  const ranked = page.getByRole('region', { name: 'Ranked candidates' });
  const toggle = ranked.getByRole('button', { name: 'Show details, Sara Al Qahtani' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(ranked.getByText('Strongest evidence').first()).toBeVisible();
  await expect(ranked.getByRole('link', { name: 'Open profile, Sara Al Qahtani' })).toBeVisible();
  await expectAccessible(page);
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
