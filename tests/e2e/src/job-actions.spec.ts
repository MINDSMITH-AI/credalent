import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// The job header's own actions: close and reopen (AIV-P1-206), edit the job's details (AIV-P1-207). Each test gets a fresh
// workspace of its own with one job stored at "Round 1 interviews" (the Jobs list reads the header's step, "Bring in
// candidates", AIV-P1-283), so the seed's jobs stay as they are. The audit entries, the
// unpublish, the unchanged scoring guide and the roles are proven against PostgreSQL in tests/integration/src/jobs.test.ts.

async function jobAtRound1(tag: string) {
  const email = `close.${tag}.${Date.now()}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(email, `Close ${tag} ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const jobId = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Platform Reliability Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Platform Reliability Engineer, synthetic demo job.',
        location: 'DIFC, Dubai',
        synthetic: true,
      });
      const version = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable LLM features.',
        competencies: [
          {
            name: 'LLM systems in production',
            evidenceExpected: 'A shipped system with real users',
            weightPercent: 100,
            levelNeeded: 4,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      await jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.');
      await jobs.changeStage(ctx, job.id, 'round_1');
      return job.id;
    });
    return { email, jobId };
  } finally {
    await db.$client.end();
  }
}

test('Scenario: Close a job with a reason, find it under Closed, and reopen it', async ({ page }) => {
  const { email, jobId } = await jobAtRound1('flow');
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page.getByRole('heading', { level: 1, name: 'Platform Reliability Engineer' })).toBeVisible();

  await page.getByRole('button', { name: 'Close job' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close this job' });
  // AIV-P1-290: the reason starts from an editable default naming the action.
  const reason = dialog.getByLabel('Why is the job closing?', { exact: false });
  await expect(reason).toHaveValue('Closed Platform Reliability Engineer');
  await dialog.getByRole('button', { name: 'Close job' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Closed', { exact: true })).toBeVisible();
  // The closed job's pages stay readable.
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).toBeVisible();
  await expectAccessible(page);

  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'Open 0' })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Platform Reliability Engineer' })).toHaveCount(0);
  await page.goto('/app/jobs?filter=closed');
  await expect(page.getByRole('radio', { name: 'Closed 1' })).toBeChecked();
  const row = page
    .getByRole('article')
    .filter({ has: page.getByRole('link', { name: 'Platform Reliability Engineer' }) });
  await expect(row).toContainText('Closed');
  // AIV-P1-670: a closed job's one action is "See shortlist" (it reopens from its header, AIV-P1-478), never "Add CVs".
  await expect(row.getByRole('link', { name: 'See shortlist' })).toBeVisible();
  await expect(row).not.toContainText('Add CVs');

  await row.getByRole('link', { name: 'Platform Reliability Engineer' }).click();
  await page.getByRole('button', { name: 'Reopen job' }).click();
  const reopen = page.getByRole('dialog', { name: 'Reopen this job' });
  await expect(reopen.getByLabel('Why is the job reopening?', { exact: false })).toHaveValue(
    'Reopened Platform Reliability Engineer',
  );
  await reopen.getByLabel('Why is the job reopening?', { exact: false }).fill('Offer declined');
  // AIV-P1-725: reopening asks for the day applications close.
  await reopen.getByLabel('Applications close', { exact: true }).fill('2099-01-31');
  await reopen.getByRole('button', { name: 'Reopen job' }).click();
  await expect(reopen).toBeHidden();
  await expect(page.getByText('Closed', { exact: true })).toHaveCount(0);

  await page.goto('/app/jobs');
  // AIV-P1-283: the row reads the job header's current step: approved, with nobody brought in yet.
  await expect(
    page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Platform Reliability Engineer' }) }),
  ).toContainText('Add CVs');
  await expect(page.getByRole('radio', { name: 'Closed 0' })).toBeVisible();
});

test('Scenario: Editing the title and location from the job header shows on Jobs', async ({ page }) => {
  const { email, jobId } = await jobAtRound1('edit');
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/description`);
  await page.getByRole('button', { name: 'Edit job details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit job details' });
  const title = dialog.getByRole('textbox', { name: 'Job title' });
  await expect(title).toHaveValue('Platform Reliability Engineer');
  await title.fill('Platform Reliability Engineer, Applied ML');
  await dialog.getByRole('textbox', { name: 'Location (optional)' }).fill('Dubai, hybrid');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Platform Reliability Engineer, Applied ML' }),
  ).toBeVisible();
  await expect(page.getByText(/Dubai, hybrid/)).toBeVisible();

  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: 'Platform Reliability Engineer, Applied ML' })).toBeVisible();
});
