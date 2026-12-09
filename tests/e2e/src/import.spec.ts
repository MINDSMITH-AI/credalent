import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { blobUrl, databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-267: Add CVs in Simple mode (board S.2, docs/01-design/artboards/SimpleUpload.dc.html), at
// /app/jobs/[jobId]/import. As AP, admin of "Demo" (seed.ts), on Senior AI Engineer: its assessed applicants give the
// done summary (Youssef Aziz, with no CV on record since 14 Nov, does not hold it on "Reading"). The live progress is
// a job of this spec's own workspace with a CV received just now and not yet assessed; the latest five and the board's
// figures are proven in AddCvs.test.tsx and addCvs.test.ts.
// The drop here fails each upload on purpose (`drop` aborts the PUT to Blob storage) to prove "Try again"; upload, check
// and confirm through to the ranking are add-cvs-check.spec.ts (AIV-P1-214), which this page opens the same dialog for.
const AP = 'ap@example.com';
// Its own workspace and users for the empty job, the waiting scoring guide and the job-scoped member (made through the
// contracts, as seed.ts does), so no seeded user, job or screenshot changes.
let creator: string;
let owner: string;
const IMPORT_PATH = /^\/app\/jobs\/[0-9a-f-]{36}\/import$/;

const row = (page: Page, title: string) => page.getByRole('row').filter({ hasText: title });

async function openFromJobs(page: Page, title: string, addCvsButton = true) {
  await page.goto('/app/jobs');
  if (addCvsButton) await row(page, title).getByRole('link', { name: 'Add CVs' }).click();
  else {
    // Add CVs is the job's Candidates stage when the row's next action is another: "Approve the scoring guide"
    // (AIV-P1-165), or My desk's action, such as Senior AI Engineer's "Request evidence from 3" (AIV-P1-321).
    await row(page, title).getByRole('link', { name: title }).click();
    const stages = page.getByRole('navigation', { name: 'Stages of this job' });
    // Followed, not clicked: a clicked stage keeps its hover and focus, which the page's screenshot would catch.
    await page.goto((await stages.getByRole('link', { name: /^\d\. Add CVs/ }).getAttribute('href')) ?? '');
  }
  await expect(page).toHaveURL((url) => IMPORT_PATH.test(url.pathname));
  // The title streams in after the page commits: waiting for it means axe never reads a page mid-navigation.
  await expect(page).toHaveTitle(`Add CVs · ${title} · Credalent`);
}

const pdf = (n: number) => ({ name: `cv-sample-${n}.pdf`, mimeType: 'application/pdf', buffer: `%PDF-1.7 ${n}` });
const png = { name: 'photo-sample.png', mimeType: 'image/png', buffer: 'png' };

/** Drops files on the drop zone, as a browser's drag and drop does; their PUT to Blob storage fails. */
async function drop(page: Page, files: { name: string; mimeType: string; buffer: string }[]) {
  await page.route(`${blobUrl}/**`, (route) => route.abort());
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File([f.buffer], f.name, { type: f.mimeType }));
    return data;
  }, files);
  await page.getByText('Drop all the CVs here').dispatchEvent('drop', { dataTransfer: transfer });
}

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+import-${stamp}@example.com`;
  owner = `hana+import-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Import ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const ownerUserId = await syntheticUser(db, owner);
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${ownerUserId}, 'hiring_owner', 'active')`),
    );
    await workspaces.switchWorkspace({ userId: ownerUserId }, workspaceId);
    const sent = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const versions: string[] = [];
      for (const title of ['Platform Engineer', 'Staff ML Engineer', 'Data Engineer']) {
        const job = await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          hiringOwnerUserId: ownerUserId,
          description: `${title}, synthetic e2e job.`,
          synthetic: true,
        });
        const version = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable work.',
          competencies: [
            { name: 'Delivery', evidenceExpected: 'A repository or a document', weightPercent: 60, levelNeeded: 4 },
            { name: 'Communication', evidenceExpected: 'A write-up or a reference', weightPercent: 40, levelNeeded: 3 },
          ].map((c) => ({ ...c, type: 'mandatory', origin: 'from_description' })),
        });
        versions.push((await jobs.submitRubric(ctx, version.id)).id);
      }
      return versions;
    });
    // The hiring owner approves Platform Engineer's and Data Engineer's scoring guides; Staff ML Engineer's waits.
    await workspaces.withWorkspace({ userId: ownerUserId }, workspaceId, async (ctx) => {
      await jobs.approveRubric(ctx, sent[0] ?? '', 'Synthetic: approved for the test.');
      await jobs.approveRubric(ctx, sent[2] ?? '', 'Synthetic: approved for the test.');
    });
    // Data Engineer: one CV received now, not yet assessed (the worker does not run in this harness). Its progress
    // checks hold for ten minutes after this: with no CV source written, the page then counts him as having no CV
    // (addCvs.ts withoutCv) and reads "Done".
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = (await jobs.listJobs(ctx)).find((j) => j.title === 'Data Engineer');
      if (!job) throw new Error('Data Engineer was not created.');
      await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Mark Reyes',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
    });
  } finally {
    await db.$client.end();
  }
});

test('Scenario: Watch progress: the share done and the count, announced politely, and no name in the URL', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Data Engineer');
  // Two h2 say it: the job header's page heading (AIV-P1-337) and the section's own, so the first stands for both.
  await expect(page.getByRole('heading', { level: 2, name: 'Add CVs' }).first()).toBeVisible();
  await expect(page.getByText('Add the CVs for this job. We read them and start the first pass.')).toBeVisible();
  await expect(page.locator('output').filter({ hasText: /^Reading 1 CV…0 done$/ })).toBeVisible();
  await expect(page.getByRole('img', { name: '0% done' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What happens to each CV' })).toBeVisible();
  await expect(page.getByText('Read against the 2 competencies of this job')).toBeVisible();
  // Scenario: Board tiles that are not built are not shown.
  await expect(page.getByText(/From your ATS|Forward by email|Use the 21 sample CVs|Keep it open/)).toHaveCount(0);
  // Nothing about a candidate reaches the URL.
  expect(page.url()).not.toMatch(/Mark|Reyes|cv-sample/);
});

test('Scenario: The done summary of Senior AI Engineer counts the suggestions, and "See the results" opens Results', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await openFromJobs(page, 'Senior AI Engineer', false);
  await expect(page.getByText('Add the CVs for this job. We read them and start the first pass.')).toBeVisible();
  await expect(page.getByText(/^Done\. \d+ CVs in \d+ (minutes?|hours?|days?)\.$/)).toBeVisible();
  // As on Results (simple-results.spec.ts): Sara alone matches strongly with most of it checked; the other seven are
  // below the Maybe line on what assess() stored from their evidence (seed.ts).
  for (const count of ['Interview 1', 'Verify first 0', 'Maybe 0', 'Needs evidence 7'])
    await expect(page.getByText(count, { exact: true })).toBeVisible();
  await expect(page.getByText(/From your ATS|Forward by email|Use the 21 sample CVs|Keep it open/)).toHaveCount(0);
  await page.getByRole('link', { name: 'See the results' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  expect(page.url()).not.toMatch(/Sara|Arjun|Tarek|Youssef/);
});

test('Scenario Outline: no CV yet: only the drop zone and "What happens to each CV"', async ({ page }) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Platform Engineer');
  await expect(page.getByText('Drop all the CVs here')).toBeVisible();
  await expect(page.getByText('PDF or Word, as many as you have.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What happens to each CV' })).toBeVisible();
  await expect(page.getByText('Read against the 2 competencies of this job')).toBeVisible();
  await expect(page.getByText(/Reading|Just scored|Done\./)).toHaveCount(0);
  // The sheet import (AIV-P1-103) stays reachable under the drop zone.
  await page.getByRole('link', { name: 'From a CSV or Excel file' }).click();
  await expect(page.getByRole('heading', { name: 'Import from a CSV or Excel file' })).toBeVisible();
});

test('Scenario Outline: an image is refused with the existing message, the others continue, and Try again keeps the rest', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Platform Engineer');
  const url = page.url();
  await drop(page, [pdf(1), png, pdf(2)]);
  const dialog = page.getByRole('dialog', { name: 'Add CVs' });
  await expect(dialog).toBeVisible();
  // The source and the right-to-process confirmation are still asked: nothing is added until the recruiter confirms.
  for (const radio of await dialog.getByRole('radio').all()) await expect(radio).not.toBeChecked();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  const files = dialog.getByRole('list', { name: '3 files' }).getByRole('listitem');
  await expect(files).toHaveText([
    'cv-sample-1.pdf · not added: The upload did not finish. Try again.',
    'photo-sample.png · not added: PDF or Word, up to 10 MB.',
    'cv-sample-2.pdf · not added: The upload did not finish. Try again.',
  ]);
  // "Try again" sends that file again; the others stay listed as they were.
  await dialog.getByRole('button', { name: 'Try again cv-sample-1.pdf' }).click();
  await expect(files).toHaveCount(3);
  await expect(files.nth(1)).toHaveText('photo-sample.png · not added: PDF or Word, up to 10 MB.');
  await expect(files.nth(0)).toHaveText('cv-sample-1.pdf · not added: The upload did not finish. Try again.');
  expect(page.url()).toBe(url);
});

test('Scenario Outline: the scoring guide is not approved: CVs are taken in and scoring waits for it', async ({
  page,
}) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Staff ML Engineer', false);
  await expect(
    page.getByText('CVs are taken in now. Scoring starts once the scoring guide is approved.'),
  ).toBeVisible();
  await expect(page.getByText('Read against the competencies of this job')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeVisible();
});

test('Scenario: Keyboard: "Choose files" opens the file picker, and focus comes back to it', async ({ page }) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Platform Engineer');
  const choose = page.getByRole('button', { name: 'Choose files' });
  await choose.focus();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles([{ ...pdf(3), buffer: Buffer.from(pdf(3).buffer) }]);
  const dialog = page.getByRole('dialog', { name: 'Add CVs' });
  await expect(dialog.getByRole('list', { name: '1 file' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(choose).toBeFocused();
});

// The interviewer and the hiring owner share the job-scoped path (loadJobHeader's canImport); the hiring owner here owns
// Platform Engineer. The add-applicants action's own 403 for an interviewer on the job: add-applicants.test.ts.
// SAFETY: mutation check: removed `if (!loaded.canImport) forbidden();` from the import page -> this test failed
test('Scenario Outline: a hiring owner on the job gets the 403 page for Add CVs', async ({ page, context }) => {
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Platform Engineer');
  const url = page.url();
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: owner });
  // Streamed behind loading.tsx, so the status is already sent: the 403 page is what shows.
  await page.goto(url);
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose files' })).toHaveCount(0);
  await expect(page.getByText('Drop all the CVs here')).toHaveCount(0);
});

test("Scenario: Another workspace's job", async ({ page, context }) => {
  await signIn(page, { email: AP });
  await openFromJobs(page, 'Senior AI Engineer', false);
  const path = new URL(page.url()).pathname;
  await context.clearCookies({ name: '__Host-credalent-session' });
  // The creator runs "Import <stamp>", another workspace.
  await signIn(page, { email: creator });
  expect((await page.goto(path))?.status()).toBe(404);
  await expect(page.getByText('This job does not exist or you do not have access.')).toBeVisible();
  await expect(page.getByText('Senior AI Engineer')).toHaveCount(0);
});

test('the progress bar stops moving under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, { email: creator });
  await openFromJobs(page, 'Data Engineer');
  await expect(page.locator('div[aria-hidden="true"] > div[style*="width"]')).toHaveCSS('transition-property', 'none');
});

for (const theme of themes) {
  test(`axe passes on Add CVs, with its progress and with the dialog open (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openFromJobs(page, 'Senior AI Engineer', false);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('link', { name: 'See the results' })).toBeVisible();
    await expectAccessible(page);
    // For comparing with docs/01-design/artboards/SimpleUpload.dc.html (AGENTS.md section 4).
    await expect(page).toHaveScreenshot(`import-${theme}.png`, { fullPage: true });
    await context.clearCookies({ name: '__Host-credalent-session' });
    await signIn(page, { email: creator });
    await openFromJobs(page, 'Data Engineer');
    await expect(page.getByRole('img', { name: '0% done' })).toBeVisible();
    await expectAccessible(page);
    await openFromJobs(page, 'Platform Engineer');
    await expectAccessible(page);
    await drop(page, [pdf(1), png]);
    const dialog = page.getByRole('dialog', { name: 'Add CVs' });
    // With a failed file and a refused one, so the rows' colours and Try again are checked too.
    await expect(dialog.getByRole('list', { name: '2 files' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Try again cv-sample-1.pdf' })).toBeVisible();
    await expectAccessible(page);
  });
}
