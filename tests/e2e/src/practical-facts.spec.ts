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
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-163 layer (a), J2: "Practical facts" on the candidate profile. A workspace of its own: Sara Al Qahtani
// (synthetic) applied to Senior AI Engineer, whose band is AED 30,000 to 45,000 a month. The 403 for anyone else's save,
// RLS and the audit order are proven on PostgreSQL in tests/integration/src/practical-facts.test.ts; a hiring owner's
// read-only panel in ProfileFacts.test.tsx.
let recruiter: string;
let workspaceId: string;
let sara: string;
let jobId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+facts-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Facts ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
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

test('Scenario: The recruiter records the facts; the panel shows them and the band, and the audit names no value', async ({
  page,
}) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  const panel = facts(page);
  await expect(panel).toContainText('Not checked by Credalent. Never part of the score.');
  await expect(panel).toContainText('No practical facts yet. Add them, or ask the candidate.');

  await panel.getByRole('button', { name: 'Add practical facts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add practical facts' });
  await dialog.getByLabel('Minimum amount', { exact: true }).fill('35000');
  await choose(dialog.getByLabel('Negotiable'), 'no');
  await dialog.getByLabel('Notice period, in days').fill('30');
  await choose(dialog.getByLabel('Right to work where the job is'), 'yes');
  await dialog.getByLabel('Location', { exact: true }).fill('Dubai');
  await dialog.getByLabel('Day', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(panel).toContainText('AED 35,000 a month · From the recruiter');
  await expect(panel).toContainText('30 days · From the recruiter');
  await expect(panel).toContainText('Within the band');
  await expectAccessible(page);
  // The audit entry names the fields, never a value; no address or log line carries one.
  const entry = await lastAudit();
  expect(entry).toMatchObject({ action: 'application.facts.updated', after: { jobId, source: 'recruiter' } });
  expect(JSON.stringify(entry)).not.toMatch(/Dubai|3500000|AED/);
  expect(page.url()).not.toMatch(/Dubai|35000/);
  expect(logs.join('\n')).not.toContain('Dubai');
});
