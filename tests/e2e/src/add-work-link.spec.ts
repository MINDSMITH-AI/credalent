import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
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
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-469, J2: "Add a work link" on the candidate profile. A workspace of its own: Tarek Mansour (synthetic) applied to
// Engineering Manager, Platform; Hassan Barakat, its hiring owner, is granted the job. No worker runs here, so the link
// stays "Reading…". The job-scoped refusal, the duplicate, RLS and the audit order are proven on PostgreSQL in
// tests/integration/src/repository-links.test.ts.
let recruiter: string;
let owner: string;
let workspaceId: string;
let tarek: string;
let jobId: string;
const TAREK = 'Tarek Mansour';
const REPO = 'https://github.com/example-org/platform-sre';

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+work-link-${stamp}@example.com`;
  owner = `hassan+work-link-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Work link ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const ownerId = await syntheticUser(db, owner);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      await ctx.tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${made.workspaceId}, ${ownerId}, 'hiring_owner', 'active')`,
      );
      jobId = (
        await jobs.createJob(ctx, {
          title: 'Engineering Manager, Platform',
          jobType: 'ai_llm_engineering',
          description: 'Engineering Manager, Platform, synthetic e2e job for work links.',
          synthetic: true,
        })
      ).id;
      tarek = (
        await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName: TAREK,
            identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        })
      ).personId;
      await workspaces.grantJobAccess(ctx, { userId: ownerId, jobId });
    });
  } finally {
    await db.$client.end();
  }
});

async function profile(page: Page, email: string, name: string) {
  await signIn(page, { email, name });
  await page.goto(`/app/candidates/${tarek}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: TAREK })).toBeVisible();
}

const lastAudit = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    // As the app role, inside the workspace: the audit log is under row-level security like every workspace table.
    const [row] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ action: string; after: Record<string, unknown> }>(
        sql`select action, after from audit.entry order by seq desc limit 1`,
      ),
    );
    return row;
  } finally {
    await db.$client.end();
  }
};

test.describe.configure({ mode: 'serial' });

test('Scenario Outline: Invalid links are refused with a reason, and nothing is saved', async ({ page }) => {
  await profile(page, recruiter, 'Ayesha Perera');
  const open = page.getByRole('button', { name: 'Add a work link' });
  await hydrated(open);
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Add a work link' });
  for (const link of ['ftp://work.credalent.example', 'not a link']) {
    await dialog.getByLabel('Work link').fill(link);
    await dialog.getByRole('button', { name: 'Add link' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Enter a link that starts with https://');
  }
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('article', { name: 'Work link' })).toHaveCount(0);
});

test('Scenario: Add a GitHub repository link, by keyboard; then the same link again is refused', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await profile(page, recruiter, 'Ayesha Perera');
  const open = page.getByRole('button', { name: 'Add a work link' });
  await hydrated(open);
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add a work link' });
  // Focus starts inside the dialog, on the link field.
  await expect(dialog.getByLabel('Work link')).toBeFocused();
  await page.keyboard.type(REPO);
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('radio', { name: 'From the candidate' })).toBeFocused();
  await expect(dialog.getByRole('radio', { name: 'From the candidate' })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Add link' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  // Focus returns to the button that opened the dialog.
  await expect(open).toBeFocused();
  const link = page.getByRole('article', { name: 'Work link' });
  await expect(link).toContainText(REPO);
  await expect(link).toContainText(/Linked by you on \d{1,2} [A-Z][a-z]+ · Reading…/);
  await expect(link).not.toContainText(/verified/i);
  expect(await lastAudit()).toMatchObject({ action: 'evidence.link_added', after: { jobId, origin: 'candidate' } });
  // No toast, log line or address carries the link.
  expect(page.url()).not.toContain('github');
  expect(logs.join('\n')).not.toContain('platform-sre');

  await open.click();
  await dialog.getByLabel('Work link').fill(REPO);
  await dialog.getByRole('button', { name: 'Add link' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(`This link is already on ${TAREK}’s evidence.`);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('article', { name: 'Work link' })).toHaveCount(1);
});

test('Scenario Outline: Only admins and recruiters on the job may add a link: the hiring owner sees none', async ({
  page,
}) => {
  await profile(page, owner, 'Hassan Barakat');
  await expect(page.getByRole('button', { name: 'Add a work link' })).toHaveCount(0);
  // The link added above is listed, with no URL (AGENTS.md 1.9).
  const link = page.getByRole('article', { name: 'Work link' });
  await expect(link).toContainText(/Linked by Ayesha Perera on/);
  await expect(link).not.toContainText('github.com');
});

for (const theme of themes) {
  test(`axe passes on the Add a work link dialog and the listed link (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await profile(page, recruiter, 'Ayesha Perera');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    const open = page.getByRole('button', { name: 'Add a work link' });
    await hydrated(open);
    await open.click();
    await page.getByRole('dialog', { name: 'Add a work link' }).getByLabel('Work link').fill('not a link');
    await page.getByRole('dialog').getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    await expectAccessible(page);
  });
}
