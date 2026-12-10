import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-106, a step of J2: "Authorship checks" on the Evidence page of Senior AI Engineer in AP's workspace "Demo"
// (seed.ts). The seed stores one repository read per outcome, as the reader would have: Sara 412 of 460 with a login,
// Arjun 83 of 249, Huda 3 of 18, Omar's fork, Daniel's private or deleted repository, Priya's read still pending, and
// Maria's two reads with no login, and Tarek's 0 of 17, no commit matched to him (AIV-P1-459). Sorted by ranking order,
// so each line is found by the candidate's name and repository.
const AP = 'ap@example.com';
const NO_LOGIN = 'No GitHub login supplied, so the match rests on email.';

/** Opens the job from the Jobs list, then its Evidence stage; returns the job id. */
async function openEvidence(page: Page, theme?: 'light' | 'dark') {
  if (theme)
    await page.context().addCookies([{ name: 'theme', value: theme, url: test.info().project.use.baseURL ?? '' }]);
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page
    .getByRole('navigation', { name: 'Stages of this job' })
    .getByRole('link', { name: /^\d\. Evidence/ })
    .click();
  await expect(page).toHaveURL(/\/evidence$/);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent', { timeout: 15_000 });
  if (theme) await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
}

const panel = (page: Page) => page.getByRole('region', { name: 'Authorship checks' });
const line = (page: Page, name: string, repository: string) =>
  panel(page).getByRole('listitem').filter({ hasText: name }).filter({ hasText: repository });

const LINES: [name: string, repository: string, outcome: string, reason: string][] = [
  ['Sara Al Qahtani', 'llm-eval-harness', 'Their own work', 'Authored 412 of 460 commits.'],
  ['Arjun Menon', 'queue-library', 'Shared work', 'Authored 83 of 249 commits.'],
  [
    'Huda Al Mansoori',
    'rag-kit',
    'Small share of the work',
    'Authored 3 of 18 commits. Counts as supporting evidence only.',
  ],
  [
    'Omar Al Suwaidi',
    'rag-kit',
    'Not their work',
    'This repository is a fork. Forked code is not counted as the candidate’s work.',
  ],
  ['Daniel Novak', 'support-search', 'Check live', 'This repository is private or no longer exists.'],
  ['Priya Nair', 'eval-notebook', 'Being checked', 'Reading the commit history…'],
  ['Maria Santos', 'rag-notebook', 'Authorship unclear', `Authored 30 of 35 commits. ${NO_LOGIN}`],
  ['Maria Santos', 'vector-cache', 'Authorship unclear', `Authored 18 of 22 commits. ${NO_LOGIN}`],
  // AIV-P1-459: no commit matched is unclear, not a small share, and counts for nothing.
  [
    'Tarek Mansour',
    'feature-store',
    'Authorship unclear',
    'Authored 0 of 17 commits. No commit could be matched to the candidate, so none of this repository counts.',
  ],
];

test('Scenario: Each stored status and measure has one outcome, as an icon and a word', async ({ page }) => {
  await openEvidence(page);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Authorship checks' })).toBeVisible();
  await expect(panel(page)).toContainText(
    'Did the candidate do the work they link to? Checked before any of it counts.',
  );
  for (const [name, repository, outcome, reason] of LINES) {
    const row = line(page, name, repository);
    await expect(row).toHaveCount(1);
    // The word is the chip's text and its icon is decorative: status never rests on colour alone.
    await expect(row).toContainText(outcome);
    await expect(row.locator('svg[aria-hidden="true"]').first()).toBeVisible();
    await expect(row).toContainText(reason);
  }
  // Nothing the reader does not store is claimed: no "confirmed", no "asked", no pronoun.
  await expect(panel(page)).not.toContainText(/confirmed|has been asked|maintainer|\b(her|his|she|he) /i);
  // AIV-P1-459: 0 of 17 is never "a small share", and promises nothing a login would change.
  await expect(line(page, 'Tarek Mansour', 'feature-store')).not.toContainText(
    /Small share|supporting evidence|login/i,
  );
});

test('Scenario: A private or deleted repository offers an action, which opens the preview and sends nothing', async ({
  page,
}) => {
  await openEvidence(page);
  const daniel = line(page, 'Daniel Novak', 'support-search');
  const ask = daniel.getByRole('button', { name: /^Ask them to walk through it live/ });
  await expect(ask).toHaveText('Ask them to walk through it live');
  // Only a private or deleted repository, or one with no commit matched to the candidate (AIV-P1-459), offers it.
  await expect(panel(page).getByRole('button', { name: /^Ask them to walk through it live/ })).toHaveCount(2);
  await expect(
    line(page, 'Tarek Mansour', 'feature-store').getByRole('button', { name: /^Ask them to walk through it live/ }),
  ).toHaveCount(1);
  const before = await sentRequests();
  // By keyboard; a key press before the page hydrates is lost, so Enter is pressed until the preview opens.
  const preview = page.getByRole('region', { name: /^Preview: evidence request/ });
  await expect(async () => {
    await ask.focus();
    await expect(ask).toBeFocused({ timeout: 500 });
    if ((await preview.count()) === 0) await page.keyboard.press('Enter');
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(preview).toContainText('Daniel Novak');
  // Cancelling closes it, and neither opening nor cancelling sent anything.
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  // Closing returns focus to the button that opened it.
  await expect(ask).toBeFocused();
  expect(await sentRequests()).toEqual(before);
});

for (const theme of themes)
  test(`axe passes on the Authorship checks panel (${theme})`, async ({ page }) => {
    await openEvidence(page, theme);
    await expect(panel(page).getByRole('listitem')).toHaveCount(LINES.length);
    await expectAccessible(page);
  });

/** What was sent for the job so far: the requests no longer drafts, and the emails queued for them. */
async function sentRequests() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [ap] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const workspaceId = (await createWorkspaces(db, createAudit(db)).activeWorkspace(ap?.id ?? '')) ?? '';
    return await withWorkspace(db, workspaceId, async (tx) => {
      const [row] = await tx.execute<{ requests: number; emails: number }>(
        sql`select (select count(*)::int from evidence.request where status <> 'draft') as requests,
          (select count(*)::int from notifications.message) as emails`,
      );
      return row;
    });
  } finally {
    await db.$client.end();
  }
}
