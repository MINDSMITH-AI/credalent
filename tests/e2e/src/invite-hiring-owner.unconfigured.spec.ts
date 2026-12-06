import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-280 Scenario: Email is off. The "unconfigured" project's app has OUTBOUND unset, so off, as on dev and in the
// pilot: inviting a hiring owner from the job header shows the single-use link once, and the header offers "Copy the
// link again", which makes a new one. A fresh workspace; its job added through the contract (this app has no fake model
// to draft one). Synthetic cast only.

test('Scenario: Email is off: the link is shown once, the header offers "Copy the link again", and accepting makes the owner', async ({
  page,
  browser,
  baseURL,
}) => {
  const recruiter = `ayesha.nosend.${Date.now()}@example.com`;
  // Her own address each run: she joins this workspace as a new member.
  const hudaEmail = `huda.${Date.now()}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(recruiter, `RECRUIT-SUPER no send ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  let jobId = '';
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const job = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      createJobs(workspaces, createAudit(db)).createJob(ctx, {
        title: 'Senior QA Automation Engineer (E2E run 6 Dec)',
        jobType: 'ai_llm_engineering',
        description: 'Senior QA Automation Engineer, synthetic demo job.',
        hiringOwnerUserId: null,
        synthetic: true,
      }),
    );
    jobId = job.id;
  } finally {
    await db.$client.end();
  }
  await signIn(page, { email: recruiter });
  await page.waitForURL(/\/app/);
  await page.goto(`/app/jobs/${jobId}/description`);
  await page.getByRole('button', { name: 'Invite someone new' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite a hiring owner' });
  await expect(
    dialog.getByText('Credalent does not send email here: you get a single-use link to send them yourself.'),
  ).toBeVisible();
  await dialog.getByLabel('Name').fill('Huda Client');
  await dialog.getByLabel('Email').fill(hudaEmail);
  await dialog.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(dialog).toBeHidden();

  const link = page.getByRole('textbox', { name: 'Invitation link' });
  await expect(link).toHaveValue(/\/invite\?token=/);
  const first = await link.inputValue();
  expect(first).not.toContain('huda');
  await expect(page.getByText(/Hiring owner: invited Huda Client, not yet accepted/)).toBeVisible();
  await expectAccessible(page);

  // Opened again, the link is not shown: only "Copy the link again", which makes a new one.
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Invitation link' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Copy the link again' }).click();
  await expect(page.getByRole('textbox', { name: 'Invitation link' })).not.toHaveValue(first);
  await expect(page.getByRole('textbox', { name: 'Invitation link' })).toHaveValue(/\/invite\?token=/);

  // AIV-P1-297 Scenario: Accepting makes Huda the job's hiring owner. She opens the new link, signs in and joins.
  const url = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  const invitee = await browser.newContext({ baseURL: baseURL ?? '' });
  const huda = await invitee.newPage();
  await huda.goto(url);
  await huda.getByRole('link', { name: 'Sign in or create an account' }).click();
  // signIn opens a bare /sign-in unless the redirect has landed, and that would drop `next` (the invitation).
  await expect(huda).toHaveURL(/\/sign-in\?next=/);
  await signIn(huda, { email: hudaEmail, name: 'Huda Client' });
  const join = huda.getByRole('button', { name: /^Join / });
  await join.focus();
  await huda.keyboard.press('Enter');
  await expect(huda).toHaveURL(/\/app$/);
  await invitee.close();
  await page.reload();
  await expect(page.getByText(/Hiring owner: Huda Client/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite someone new' })).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
});
