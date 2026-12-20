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
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P2-140, AIV-P2-162, J4: Archive is hidden; a person archived earlier is found under "Archived" and restored. A
// workspace of its own: Hala Saleh (archived earlier) and Sara Al Qahtani (active) applied to Senior AI Engineer. The
// archive action itself, the Inbox, the restore on arrival, RLS and the 403 are proven on PostgreSQL in
// tests/integration/src/archive-restore.test.ts.
let recruiter: string;
const HALA = 'Hala Saleh';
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
      for (const [i, displayName] of [HALA, SARA].entries()) {
        await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
      }
      await ctx.tx.execute(sql`update candidates.person set archived_at = now(), archived_by = ${made.creatorUserId},
        archive_reason = 'Moved abroad' where display_name = ${HALA}`);
    });
  } finally {
    await db.$client.end();
  }
});

const personRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

/** The Active / Archived filter: the toolbar's native select (AIV-P1-694), focused first as a keyboard user reaches it. */
async function show(page: Page, filter: 'Active' | 'Archived') {
  const select = page.getByRole('combobox', { name: 'People' });
  await select.focus();
  await choose(select, { label: filter });
  await expect(select).toContainText(filter);
}

async function allPeople(page: Page) {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto('/app/candidates?view=all');
  await expect(personRow(page, SARA)).toHaveCount(1);
  await hydrated(page.getByLabel('Search by name or email'));
}

test('Scenario: No Archive control, and an archived person is still found and restored', async ({ page }) => {
  await allPeople(page);
  await expect(page.getByRole('button', { name: /^Archive/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);

  await show(page, 'Archived');
  await expect(personRow(page, HALA)).toContainText(
    /Archived by Ayesha Perera on \d{1,2} [A-Z][a-z]+ \d{4}: Moved abroad/,
  );
  await page.getByRole('button', { name: `Restore ${HALA}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore 1 person' });
  await expectAccessible(page);
  await dialog.getByLabel('Reason').fill('Back in the shortlist');
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('1 person restored.')).toBeVisible();
  await expect(page.getByText('Nobody is archived.')).toBeVisible();
  await show(page, 'Active');
  await expect(personRow(page, HALA)).toHaveCount(1);
});
