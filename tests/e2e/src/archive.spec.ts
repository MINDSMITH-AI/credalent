import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-140, J4: Archive and restore on Candidates, "All people", and on the profile. A workspace of its own: Hala
// Saleh, Fatima Al Hammadi and Sara Al Qahtani applied to Senior AI Engineer; Sara was chosen for interview, so she is in a
// live process. Each test leaves everyone active again. The interviews, packs and requests the check reads, the Inbox,
// the restore on arrival, the merge rule, RLS and the 403 are proven on PostgreSQL in
// tests/integration/src/archive-restore.test.ts.
let recruiter: string;
const HALA = 'Hala Saleh';
const FATIMA = 'Fatima Al Hammadi';
const SARA = 'Sara Al Qahtani';

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+archive-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Archive ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const { id: jobId } = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for archiving.',
        synthetic: true,
      });
      for (const [i, displayName] of [HALA, FATIMA, SARA].entries()) {
        const { applicationId } = await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        if (displayName === SARA)
          await ctx.tx.execute(sql`update intake.application set stage = 'interview' where id = ${applicationId}`);
      }
    });
  } finally {
    await db.$client.end();
  }
});

const personRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

/** The Active / Archived filter, by keyboard: a native radio, chosen with Space. */
async function show(page: Page, filter: 'Active' | 'Archived') {
  const radio = page.getByRole('radio', { name: filter });
  await radio.focus();
  await page.keyboard.press('Space');
  await expect(radio).toBeChecked();
}

async function allPeople(page: Page) {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto('/app/candidates?view=all');
  await expect(personRow(page, SARA)).toHaveCount(1);
  await hydrated(page.getByLabel('Search by name or email'));
}

/** Restores everyone under "Archived", ending on "Active". */
async function restoreAll(page: Page, count: number) {
  await show(page, 'Archived');
  await expect(page.getByRole('button', { name: /^Restore / })).toHaveCount(count);
  await page.getByRole('checkbox', { name: /^Select all/ }).check();
  await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Restore' }).click();
  const dialog = page.getByRole('dialog', { name: count === 1 ? 'Restore 1 person' : `Restore ${count} people` });
  await dialog.getByLabel('Reason').fill('Back in the shortlist pool');
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText(count === 1 ? '1 person restored.' : `${count} people restored.`)).toBeVisible();
  await expect(page.getByText('Nobody is archived.')).toBeVisible();
  await show(page, 'Active');
}

test('Scenario: Archive one person after a preview, by keyboard; the profile says so; Restore', async ({ page }) => {
  await allPeople(page);
  await page.getByRole('button', { name: `Archive ${HALA}` }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Archive 1 person' });
  await expect(dialog).toContainText(HALA);
  await expect(dialog).toContainText('Nothing is sent or deleted, and no score or stage changes.');
  await expect(dialog).toContainText('Nothing changes until you confirm.');
  // Confirming with no reason changes nothing.
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(dialog.getByText('Give a reason')).toBeVisible();
  await dialog.getByLabel('Reason').focus();
  await page.keyboard.type('Moved abroad');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 person archived.')).toBeVisible();
  await expect(personRow(page, HALA)).toHaveCount(0);

  await show(page, 'Archived');
  const row = personRow(page, HALA);
  await expect(row).toContainText(/Archived by Ayesha Perera on \d{1,2} [A-Z][a-z]+ \d{4}: Moved abroad/);
  // The profile still opens, with the icon and the word.
  await row.getByRole('link', { name: HALA }).click();
  await expect(page.getByRole('heading', { level: 1, name: HALA })).toBeVisible();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  // The job's ranking keeps her, with the icon and the word: in the table, or named under it while not assessed.
  await page.getByRole('link', { name: 'Back to the Senior AI Engineer ranking' }).click();
  await expect(
    page
      .locator('tr, li')
      .filter({ has: page.getByRole('link', { name: HALA, exact: true }) })
      .getByRole('button', { name: 'Archived' }),
  ).toBeVisible();
  await page.goto('/app/candidates?view=all');
  await hydrated(page.getByLabel('Search by name or email'));
  await restoreAll(page, 1);
  await expect(personRow(page, HALA)).toHaveCount(1);
});

test('Scenario: Several people at once: Sara is named with her reason, the others are archived', async ({ page }) => {
  await allPeople(page);
  for (const name of [FATIMA, HALA, SARA]) await page.getByRole('checkbox', { name: `Select ${name}` }).check();
  await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Archive' }).click();
  const dialog = page.getByRole('dialog', { name: 'Archive 2 people' });
  await expect(dialog).toContainText('2 people will be archived:');
  await expect(dialog).toContainText(`${SARA} is in a live process on Senior AI Engineer. Record the decision first.`);
  await dialog.getByLabel('Reason').fill('Not hiring for this now');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('2 people archived.')).toBeVisible();
  await expect(personRow(page, FATIMA)).toHaveCount(0);
  await expect(personRow(page, HALA)).toHaveCount(0);
  await expect(personRow(page, SARA)).toHaveCount(1);
  await restoreAll(page, 2);
});

test('Scenario: Not while a process is running: archiving Sara from her profile is refused', async ({ page }) => {
  await allPeople(page);
  await personRow(page, SARA).getByRole('link', { name: SARA }).click();
  await expect(page.getByRole('heading', { level: 1, name: SARA })).toBeVisible();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nobody here can be archived now' });
  await expect(dialog).toContainText(`${SARA} is in a live process on Senior AI Engineer. Record the decision first.`);
  await expect(dialog.getByRole('button', { name: 'Archive', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Archived', { exact: true })).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on the archive preview and the Archived filter (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await allPeople(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: `Archive ${HALA}` }).click();
    await expect(page.getByRole('dialog', { name: 'Archive 1 person' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await show(page, 'Archived');
    await expect(page.getByText('Nobody is archived.')).toBeVisible();
    await expectAccessible(page);
  });
}
