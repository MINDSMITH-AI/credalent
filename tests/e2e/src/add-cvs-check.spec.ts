import { createHash } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Locator, Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectKeyboardPath } from './a11y.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-214, a step of J2: upload, check and confirm CVs in the Add CVs dialog, end to end. The browser PUTs each CV to
// Azurite with the signed URL, the upload settles clean at once (MALWARE_SCANNING off, as on dev), and the check and
// the add read the stored files on the server. Each test has its own approved workspace (as import.spec.ts does), so
// no seeded job, count or screenshot changes, and a rerun never meets "Already on this job". Synthetic files only.
const CONFIRMATION = 'I am responsible for having the right to process these CVs for Senior AI Engineer.';
const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n% synthetic CV for the e2e test: ${name}\n`),
});
const a = pdf('cv-sample-a.pdf');
const b = pdf('cv-sample-b.pdf');
const c = pdf('cv-sample-c.pdf');

/** A fresh workspace with Senior AI Engineer (scoring guide approved), and Tarek Mansour on Staff Backend Engineer. */
async function setup(tag: string, tarekCv?: Buffer, sheetRow = false) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `ap+${tag}-${stamp}@example.com`;
  const made = await approvedWorkspace(email, `Add CVs ${tag} ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    return await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the Add CVs check.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Retrieval and evaluation',
            evidenceExpected: 'Evidence of retrieval and evaluation',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      if (sheetRow)
        // A spreadsheet row with no CV link: no file arrived, so it reads "no CV was added" (AIV-P1-317).
        await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: 'Rana Malik',
            identifiers: [
              { type: 'cv_hash', value: createHash('sha256').update('rana-malik-sheet-row').digest('hex') },
            ],
            synthetic: true,
          },
          source: 'spreadsheet',
          fileIds: [],
        });
      if (tarekCv) {
        const other = await jobs.createJob(ctx, {
          title: 'Staff Backend Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Staff Backend Engineer, synthetic e2e job for the Add CVs check.',
          synthetic: true,
        });
        // The hash the files module stores for the uploaded bytes, so the check finds him by his CV.
        await receiveConfirmed(intake, ctx, {
          jobId: other.id,
          person: {
            displayName: 'Tarek Mansour',
            identifiers: [{ type: 'cv_hash', value: createHash('sha256').update(tarekCv).digest('hex') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
      }
      return { email, jobId: job.id };
    });
  } finally {
    await db.$client.end();
  }
}

/** Tabs forward until `target` has focus, as a keyboard user would reach it. */
async function tabTo(page: Page, target: Locator) {
  for (let press = 0; press < 30 && !(await target.evaluate((el) => el === document.activeElement)); press++)
    await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}

async function openDialog(page: Page, jobId: string) {
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  await page.getByRole('button', { name: 'Add CVs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add CVs' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Scenario: Upload, check and confirm several CVs (J2 Playwright step)', async ({ page }) => {
  test.setTimeout(60_000); // the refresh wait below adds up to one 5 s tick on a slow runner
  const { email, jobId } = await setup('batch', undefined, true);
  await signIn(page, { email });
  const dialog = await openDialog(page, jobId);
  await dialog.getByRole('radio', { name: 'Referral' }).check();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Choose CV files' }).click();
  await (await chooser).setFiles([a, b, a]);
  await expect(dialog.getByRole('heading', { name: 'Check before adding: 3 files read' })).toBeVisible();
  await expect(dialog.getByText(/^2 people · 1 merged in this batch\./)).toBeVisible();
  await expect(dialog.getByText('Duplicate merged')).toHaveCount(1);
  await expect(dialog.getByRole('listitem').nth(2)).toContainText('Duplicate merged');
  await dialog.getByRole('checkbox', { name: CONFIRMATION }).check();
  await dialog.getByRole('button', { name: 'Add 3 CVs' }).click();
  await expect(
    dialog.getByText(
      '2 people added to Senior AI Engineer. Their work is being read against the scoring guide now. Most finish within a few minutes.',
    ),
  ).toBeVisible();
  // The URL carries the job's opaque id only, never a file name.
  expect(page.url()).not.toMatch(/cv-sample/);
  await dialog.getByRole('link', { name: 'Go to ranking' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${jobId}/candidates$`));
  // Both people are listed, unnamed until the worker reads their CVs (it does not run in this harness).
  const notAssessed = page.getByRole('list', { name: 'Not assessed yet' });
  await expect(notAssessed.getByRole('link', { name: 'Unnamed applicant' })).toHaveCount(2);
  // AIV-P1-317: their CVs arrived, so the rows say so (the worker has not stored a CV source) and keep refreshing.
  const unnamed = notAssessed.getByRole('listitem').filter({ hasText: 'Unnamed applicant' });
  for (const row of await unnamed.all()) {
    await expect(row).toContainText('CV received, reading soon');
    await expect(row).not.toContainText('no CV was added');
    await expect(row.getByRole('button', { name: /Try again/ })).toHaveCount(0);
  }
  await expect(page.getByText('Assessing 2 CVs')).toBeVisible();
  // The page refreshes itself every 5 s while a row reads "received": one ranking refresh request within a few ticks.
  await page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === `/app/jobs/${jobId}/candidates` &&
      request.url().includes('_rsc') &&
      !request.headers()['next-router-prefetch'],
    { timeout: 12_000 },
  );
  // The sheet row with no CV link still reads "no CV was added" and is not counted as assessing.
  await expect(notAssessed.getByRole('listitem').filter({ hasText: 'Rana Malik' })).toContainText(
    'Not started: no CV was added',
  );
  // The profile says the same, and its URL carries opaque ids only.
  // SAFETY: mutation check: loadProfile passed cvReceived: false -> this test failed (profile read "no CV was added")
  await unnamed.first().getByRole('link', { name: 'Unnamed applicant' }).click();
  // Wait for the profile itself: the ranking, still on screen until then, carries the same words.
  await expect(page).toHaveURL(/\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('CV received, reading soon').first()).toBeVisible();
  expect(page.url()).not.toMatch(/cv-sample/);
});

test("Scenario: An earlier person's CV warns but does not block (J2 Playwright step)", async ({ page }) => {
  const { email, jobId } = await setup('also-in', c.buffer);
  await signIn(page, { email });
  const dialog = await openDialog(page, jobId);
  await dialog.getByRole('radio', { name: 'Referral' }).check();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Choose CV files' }).click();
  await (await chooser).setFiles([c]);
  await expect(dialog.getByText('Also in Staff Backend Engineer')).toBeVisible();
  await dialog.getByRole('checkbox', { name: CONFIRMATION }).check();
  await expect(dialog.getByRole('button', { name: 'Add 1 CV' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Add 1 CV' }).click();
  await expect(dialog.getByText(/^1 person added to Senior AI Engineer\./)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('list', { name: 'Not assessed yet' }).getByRole('link')).toHaveText(['Tarek Mansour']);
});

for (const theme of themes) {
  test(`Scenario Outline: The J2 step is keyboard operable and accessible in both themes (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const { email, jobId } = await setup(`keys-${theme}`);
    await signIn(page, { email });
    const dialog = await openDialog(page, jobId);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The sources are one radio group, chosen with the arrow keys; Radix moves focus into the dialog.
    await dialog.getByRole('radio', { name: 'LinkedIn' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('radio', { name: 'Referral' })).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Choose CV files' })).toBeFocused();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles([a, b, a]);
    await expect(dialog.getByRole('heading', { name: 'Check before adding: 3 files read' })).toBeVisible();
    await expectAccessible(page);
    // Every control in the dialog is reached by Tab, with its focus ring.
    await expectKeyboardPath(page);
    const box = dialog.getByRole('checkbox', { name: CONFIRMATION });
    await tabTo(page, box);
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    const add = dialog.getByRole('button', { name: 'Add 3 CVs' });
    await tabTo(page, add);
    await page.keyboard.press('Enter');
    await expect(dialog.getByText(/^2 people added to Senior AI Engineer\./)).toBeVisible();
    await expectAccessible(page);
    await expectKeyboardPath(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add CVs' })).toBeFocused();
    // AIV-P1-317: the received row and its profile are reached by keyboard and are accessible.
    await expect(page.getByText('CV received, reading soon').first()).toBeVisible();
    await expectAccessible(page);
    const profile = page.getByRole('list', { name: 'Not assessed yet' }).getByRole('link').first();
    await tabTo(page, profile);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('CV received, reading soon').first()).toBeVisible();
    await expectAccessible(page);
    await expectKeyboardPath(page);
  });
}
