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
import { chooseFromMenu, expectAccessible, profileActions } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-469, J2: "Add a work link" on the candidate profile. A workspace of its own: Tarek Mansour (synthetic) applied to
// Engineering Manager, Platform. No worker runs here, so the link stays "Reading…". The job-scoped refusal, the
// duplicate, RLS and the audit order are proven on PostgreSQL in tests/integration/src/repository-links.test.ts; a
// refused link's message in addLink.test.ts.
let recruiter: string;
let workspaceId: string;
let tarek: string;
let jobId: string;
const TAREK = 'Tarek Mansour';
const REPO = 'https://github.com/example-org/platform-sre';

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+work-link-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Work link ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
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
    });
  } finally {
    await db.$client.end();
  }
});

async function profile(page: Page) {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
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

test('Scenario: Add a GitHub repository link: it is listed as reading, audited, and in no address', async ({
  page,
}) => {
  await profile(page);
  // "Add a work link" is in the profile's Actions menu (AIV-P1-694).
  await chooseFromMenu(page, profileActions(page), 'Add a work link');
  const dialog = page.getByRole('dialog', { name: 'Add a work link' });
  await dialog.getByLabel('Work link').fill(REPO);
  await dialog.getByRole('button', { name: 'Add link' }).click();
  await expect(dialog).toBeHidden();
  const link = page.getByRole('article', { name: 'Work link' });
  await expect(link).toContainText(REPO);
  await expect(link).toContainText(/Linked by you on \d{1,2} [A-Z][a-z]+ · Reading…/);
  await expect(link).not.toContainText(/verified/i);
  await expectAccessible(page);
  expect(await lastAudit()).toMatchObject({ action: 'evidence.link_added', after: { jobId, origin: 'candidate' } });
  // The address never carries the link.
  expect(page.url()).not.toContain('github');
});
