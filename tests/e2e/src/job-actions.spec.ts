import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';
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
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic demo job.',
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
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();

  await page.getByRole('button', { name: 'Close job' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close this job' });
  await expect(dialog.getByText('Any listing on Credalent jobs is taken down.', { exact: false })).toBeVisible();
  // AIV-P1-290: the reason starts from an editable default naming the action.
  const reason = dialog.getByLabel('Why is the job closing?', { exact: false });
  await expect(reason).toHaveValue('Closed Senior AI Engineer');
  // Scenario: A reason is required.
  await reason.fill('');
  await dialog.getByRole('button', { name: 'Close job' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Say why the job is closing.');
  // Opened again with the reason cleared, the default is back; the job closes with it.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close job' }).click();
  await expect(reason).toHaveValue('Closed Senior AI Engineer');
  // AIV-P1-478: the dialog says what closing does to requests, client links and interviews.
  await expect(dialog).toContainText(
    'Open evidence requests are closed, so no reminders go out. Client links stop working. Interviews not yet held stay on the calendar until you cancel them.',
  );
  await dialog.getByRole('button', { name: 'Close job' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Closed', { exact: true })).toBeVisible();
  // The closed job's pages stay readable.
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).toBeVisible();
  // AIV-P1-478 "Every tab says the job is closed": the banner, and nothing that adds or contacts.
  for (const tab of ['candidates', 'import', 'rubric']) {
    await page.goto(`/app/jobs/${jobId}/${tab}`);
    await expect(page.getByText('This job is closed. Reopen it to make changes.')).toBeVisible();
    for (const name of ['Add CVs', 'Edit job details', 'Request evidence', 'Invite to interview'])
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reopen job' })).toBeVisible();
  }
  await expectAccessible(page);

  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'Active 0' })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Senior AI Engineer' })).toHaveCount(0);
  // The tabs are a native radio group: from "Active", the left arrow wraps to the last tab, "Closed".
  await page.getByRole('radio', { name: 'Active 0' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'Closed 1' })).toBeChecked();
  await expect(page).toHaveURL(/\?filter=closed$/);
  const row = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Senior AI Engineer' }) });
  await expect(row).toContainText('Closed');
  // AIV-P1-478: a closed job's next action is "Reopen job", never "Add CVs".
  await expect(row.getByRole('link', { name: 'Reopen job' })).toBeVisible();
  await expect(row).not.toContainText('Add CVs');

  await row.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page.getByRole('button', { name: 'Reopen job' }).click();
  const reopen = page.getByRole('dialog', { name: 'Reopen this job' });
  await expect(reopen.getByLabel('Why is the job reopening?', { exact: false })).toHaveValue(
    'Reopened Senior AI Engineer',
  );
  await reopen.getByLabel('Why is the job reopening?', { exact: false }).fill('Offer declined');
  await reopen.getByRole('button', { name: 'Reopen job' }).click();
  await expect(reopen).toBeHidden();
  await expect(page.getByText('Closed', { exact: true })).toHaveCount(0);

  await page.goto('/app/jobs');
  // AIV-P1-283: the row reads the job header's current step: approved, with nobody brought in yet.
  await expect(
    page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Senior AI Engineer' }) }),
  ).toContainText('Add CVs');
  await expect(page.getByRole('radio', { name: 'Closed 0' })).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on the close dialog, by keyboard, and Escape closes it (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    const { email, jobId } = await jobAtRound1(theme);
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email });
    await page.goto(`/app/jobs/${jobId}/candidates`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // "Edit job details", then "Close job", follow "Add CVs" in the header's actions.
    await page.getByRole('button', { name: 'Add CVs' }).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Close job' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Close this job' });
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Close job' })).toBeFocused();
    await expect(page.getByText('Closed', { exact: true })).toHaveCount(0);
  });
}

test('Scenario: Editing the title and location from the job header shows on Jobs; the title is required', async ({
  page,
}) => {
  const { email, jobId } = await jobAtRound1('edit');
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/description`);
  await page.getByRole('button', { name: 'Edit job details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit job details' });
  await expect(dialog.getByText('Your scoring guide does not change.', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'edit the scoring guide.' })).toHaveAttribute(
    'href',
    `/app/jobs/${jobId}/rubric`,
  );
  const title = dialog.getByRole('textbox', { name: 'Job title' });
  await expect(title).toHaveValue('Senior AI Engineer');
  // Scenario: The title is required.
  await title.fill('');
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter the job title.');
  await title.fill('Senior AI Engineer, Applied ML');
  await dialog.getByRole('textbox', { name: 'Location (optional)' }).fill('Dubai, hybrid');
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer, Applied ML' })).toBeVisible();
  await expect(page.getByText(/Dubai, hybrid/)).toBeVisible();

  // The scoring-guide link closes the form as it opens the rubric page.
  await page.getByRole('button', { name: 'Edit job details' }).click();
  await dialog.getByRole('link', { name: 'edit the scoring guide.' }).click();
  await expect(page).toHaveURL(`/app/jobs/${jobId}/rubric`);
  await expect(dialog).toBeHidden();

  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: 'Senior AI Engineer, Applied ML' })).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on the edit details form, by keyboard, and Escape closes it (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    const { email, jobId } = await jobAtRound1(`edit-${theme}`);
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email });
    await page.goto(`/app/jobs/${jobId}/candidates`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: 'Add CVs' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Edit job details' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Edit job details' });
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Edit job details' })).toBeFocused();
  });
}

// AIV-P1-517 "A stale tab on a closed job says the job is closed": one tab closes the job, the other still holds the
// edit form; its save is refused on the server and lands on the job, which says why, not on the generic 403 page.
// SAFETY: mutation check: dropped the JobClosedError branch from refused (server/workspace.ts) -> this test failed (the 403 page)
test('Scenario: A stale tab on a closed job says the job is closed', async ({ page }) => {
  const { email, jobId } = await jobAtRound1('stale');
  await signIn(page, { email });
  await page.goto(`/app/jobs/${jobId}/description`);
  await page.getByRole('button', { name: 'Edit job details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit job details' });
  await dialog.getByRole('textbox', { name: 'Location (optional)' }).fill('Dubai, hybrid');

  const other = await page.context().newPage();
  await other.goto(`/app/jobs/${jobId}/candidates`);
  await other.getByRole('button', { name: 'Close job' }).click();
  const close = other.getByRole('dialog', { name: 'Close this job' });
  await close.getByRole('button', { name: 'Close job' }).click();
  await expect(close).toBeHidden();
  await other.close();

  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('This job is closed. Reopen it to make changes.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${jobId}/[a-z]+$`));
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toHaveCount(0);
  await expect(page.getByText(/Dubai, hybrid/)).toHaveCount(0);
});
