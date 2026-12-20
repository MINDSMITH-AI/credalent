import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { choose } from './choose.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P2-163 layer (a), J2: "Practical facts" on the candidate profile. A workspace of its own: Sara Al Qahtani
// (synthetic) applied to Senior AI Engineer, whose band is AED 30,000 to 45,000 a month; Hassan Barakat, its hiring
// owner, is granted the job. The 403 for his save, RLS and the audit order are proven on PostgreSQL in
// tests/integration/src/practical-facts.test.ts.
let recruiter: string;
let owner: string;
let workspaceId: string;
let sara: string;
let jobId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+facts-${stamp}@example.com`;
  owner = `hassan+facts-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Facts ${stamp}`);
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
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for practical facts.',
        synthetic: true,
      });
      jobId = job.id;
      await jobs.updateJobDetails(ctx, jobId, {
        title: job.title,
        description: job.description,
        location: job.location,
        facts: { salary: { minMinor: 3_000_000, maxMinor: 4_500_000, currency: 'AED', period: 'month' } },
      });
      sara = (
        await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName: 'Sara Al Qahtani',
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

const facts = (page: Page) => page.getByRole('region', { name: 'Practical facts' });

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

test('Scenario: The recruiter records the facts by keyboard; the panel shows them and the band, axe clean in light and dark', async ({
  page,
}) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  const panel = facts(page);
  await expect(panel).toContainText('Not checked by Credalent. Never part of the evidence score.');
  await expect(panel).toContainText('No practical facts yet. Add them, or ask the candidate.');

  const open = panel.getByRole('button', { name: 'Add practical facts' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add practical facts' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('From', { exact: true }).focus();
  await page.keyboard.type('35000');
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('To', { exact: true })).toBeFocused();
  await page.keyboard.type('40000');
  await choose(dialog.getByLabel('Negotiable'), 'no');
  await dialog.getByLabel('Notice period, in days').fill('30');
  await choose(dialog.getByLabel('Right to work where the job is'), 'yes');
  await dialog.getByLabel('Location', { exact: true }).fill('Dubai');
  await dialog.getByLabel('Day', { exact: true }).focus();
  await page.keyboard.press('Space');
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Save' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect(panel).toContainText('AED 35,000 to 40,000 a month · From the recruiter');
  await expect(panel).toContainText('30 days · From the recruiter');
  await expect(panel).toContainText('Within the band');
  await expect(panel.getByRole('button', { name: 'Edit practical facts' })).toBeVisible();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  // The audit entry names the fields, never a value; no address or log line carries one.
  const entry = await lastAudit();
  expect(entry).toMatchObject({ action: 'application.facts.updated', after: { jobId, source: 'recruiter' } });
  expect(JSON.stringify(entry)).not.toMatch(/Dubai|3500000|AED/);
  expect(page.url()).not.toMatch(/Dubai|35000/);
  expect(logs.join('\n')).not.toContain('Dubai');
});

test('Scenario: A refused value names the field and nothing is saved', async ({ page }) => {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  await facts(page).getByRole('button', { name: 'Edit practical facts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit practical facts' });
  await dialog.getByLabel('Notice period, in days').fill('200');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toContainText('Enter a notice period from 0 to 180 days.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(facts(page)).toContainText('30 days · From the recruiter');
});

test('Scenario Outline: The hiring owner reads the facts and has no button to change them', async ({ page }) => {
  await signIn(page, { email: owner, name: 'Hassan Barakat' });
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  await expect(facts(page)).toContainText('AED 35,000 to 40,000 a month · From the recruiter');
  await expect(facts(page).getByRole('button')).toHaveCount(0);
});
