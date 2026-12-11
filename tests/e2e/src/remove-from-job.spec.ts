import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-465, a step of J2: Remove from job, with a reason, after a preview; Undo; Stage: Removed and Restore to job;
// the Inbox's bulk removal; and the profile of someone chosen for interview, who ends in the pack instead. A workspace
// of its own: Senior AI Engineer with an approved scoring guide, Daniel Novak and Priya Nair assessed at 55, Arjun Menon
// assessed and chosen for interview, and Omar Al Suwaidi and Maria Santos new in the Inbox. Serial: each test leaves
// everyone on the job again. Stored columns, the pack and request refusals, RLS and the 403 are proven on PostgreSQL in
// tests/integration/src/choose-for-interview.test.ts.
test.describe.configure({ mode: 'serial' });

let creator: string;
const JOB = 'Senior AI Engineer';

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ayesha+remove-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Remove ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const { approvedRubric } = createApprovedRubricReads();
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: JOB,
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for removing applications.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60, 4), competency('Cost and reliability', 40, 3)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const python = rubric.competencies.find((c) => c.name === 'Python service engineering')?.id ?? '';
      const people = ['Daniel Novak', 'Priya Nair', 'Arjun Menon', 'Omar Al Suwaidi', 'Maria Santos'];
      for (const [i, name] of people.entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        if (i > 2) continue;
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'repository',
            label: 'rag-service',
            url: 'https://code.credalent.example/candidate/rag-service',
            blobFileId: null,
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: 'Commit history',
          },
          items: [
            {
              excerpt: 'authored 301 of 340 commits',
              excerptSpan: null,
              provenance: 'corroborated',
              strength: 'strong',
              limit: 'Shows the code, not its use.',
              competencies: [{ jobId: job.id, competencyId: python, level: 5 }],
            },
          ],
          synthetic: true,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        // Assessed and taken out of the Inbox; Arjun was chosen for interview.
        await ctx.tx.execute(
          sql`update intake.application set stage = ${name === 'Arjun Menon' ? 'interview' : 'assessing'} where id = ${applicationId}`,
        );
      }
    });
  } finally {
    await db.$client.end();
  }
});

const preview = (page: Page) => page.getByRole('region', { name: /^Remove \d+ (person|people) from / });

async function openRanking(page: Page) {
  await signIn(page, { email: creator, name: 'Ayesha Perera' });
  await page.goto('/app/jobs');
  const job = page.getByRole('link', { name: JOB });
  await hydrated(job);
  await job.click();
  await expect(page).toHaveTitle(`Ranking · ${JOB} · Credalent`);
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  await expect(table.getByRole('link', { name: 'Daniel Novak', exact: true })).toBeVisible();
  return table;
}
const row = (page: Page, name: string) =>
  page.getByRole('table', { name: 'Ranked candidates' }).getByRole('row').filter({ hasText: name });

async function removeDaniel(page: Page, reason: string) {
  await row(page, 'Daniel Novak').getByRole('button', { name: 'More actions for Daniel Novak' }).click();
  await page.getByRole('button', { name: 'Remove from job: Daniel Novak' }).click();
  await expect(preview(page).getByRole('heading')).toHaveText(`Remove 1 person from ${JOB}?`);
  await preview(page).getByRole('radio', { name: reason }).check();
  await preview(page).getByRole('button', { name: 'Remove from job' }).click();
  await expect(page.getByText(`1 person removed from ${JOB}.`)).toBeVisible({ timeout: 20_000 });
  await expect(row(page, 'Daniel Novak')).toHaveCount(0);
}

test('Scenario: Remove one application from the ranking after a preview, by keyboard; Undo', async ({ page }) => {
  const table = await openRanking(page);
  // Daniel, Priya and Arjun are assessed; the count drops by one with the removal.
  await expect(page.getByText('3 assessed for this job, highest first')).toBeVisible();
  await table.getByRole('button', { name: 'More actions for Daniel Novak' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Remove from job: Daniel Novak' }).focus();
  await page.keyboard.press('Enter');
  await expect(preview(page).getByRole('heading')).toHaveText(`Remove 1 person from ${JOB}?`);
  await expect(preview(page)).toContainText(
    'Their applications leave this job’s ranking and the Inbox. Their evidence and their other jobs are kept. Nobody is contacted.',
  );
  const confirm = preview(page).getByRole('button', { name: 'Remove from job' });
  await expect(confirm).toBeDisabled();
  // A radio is chosen with Space, as a native one is.
  const reason = preview(page).getByRole('radio', { name: 'Not suitable for this job' });
  await reason.focus();
  await page.keyboard.press('Space');
  await expect(reason).toBeChecked();
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(`1 person removed from ${JOB}.`)).toBeVisible({ timeout: 20_000 });
  await expect(row(page, 'Daniel Novak')).toHaveCount(0);
  await expect(row(page, 'Priya Nair')).toHaveCount(1);
  await expect(page.getByText('2 assessed for this job, highest first')).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText(`Daniel Novak is back on ${JOB}.`)).toBeVisible();
  await expect(row(page, 'Daniel Novak')).toHaveCount(1);
});

test('Scenario: Stage: Removed shows who removed it and why; Restore to job', async ({ page }) => {
  await openRanking(page);
  await removeDaniel(page, 'Wrong CV or duplicate');
  await page.getByLabel('Stage', { exact: true }).selectOption({ label: 'Stage: Removed' });
  const removed = row(page, 'Daniel Novak');
  // No bulk action reaches a removed row: it has no checkbox.
  await expect(page.getByRole('checkbox', { name: 'Select Daniel Novak' })).toHaveCount(0);
  await expect(removed).toContainText(/Removed \d{1,2} [A-Z][a-z]{2,} by Ayesha Perera · Wrong CV or duplicate/);
  await removed.getByRole('button', { name: 'Restore to job: Daniel Novak' }).click();
  await expect(page.getByText(`Daniel Novak is back on ${JOB}.`)).toBeVisible();
  await page.getByLabel('Stage', { exact: true }).selectOption({ label: 'Stage: all' });
  await expect(row(page, 'Daniel Novak')).toHaveCount(1);
});

test('Scenario Outline: Remove in bulk from the Inbox with "Other" and its text; Cancel changes nothing', async ({
  page,
}) => {
  await signIn(page, { email: creator, name: 'Ayesha Perera' });
  await page.goto('/app/inbox');
  for (const name of ['Omar Al Suwaidi', 'Maria Santos']) {
    const box = page.getByRole('checkbox', { name: `Select ${name}` });
    await hydrated(box);
    await box.check();
  }
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await bar.getByRole('button', { name: 'Remove from job' }).click();
  await expect(preview(page).getByRole('heading')).toHaveText(`Remove 2 people from ${JOB}?`);
  await preview(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Select Omar Al Suwaidi' })).toBeChecked();

  await bar.getByRole('button', { name: 'Remove from job' }).click();
  await preview(page).getByRole('radio', { name: 'Other' }).check();
  const confirm = preview(page).getByRole('button', { name: 'Remove from job' });
  await expect(confirm).toBeDisabled();
  await preview(page).getByRole('textbox', { name: 'Reason' }).fill('Uploaded to the wrong job by me');
  await confirm.click();
  await expect(page.getByText(`2 people removed from ${JOB}.`)).toBeVisible({ timeout: 20_000 });
  for (const name of ['Omar Al Suwaidi', 'Maria Santos'])
    await expect(page.getByRole('checkbox', { name: `Select ${name}` })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText(`2 people are back on ${JOB}.`)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select Omar Al Suwaidi' })).toHaveCount(1);
});

test('Scenario: Refused once chosen for interview: the profile says where it ends', async ({ page }) => {
  await openRanking(page);
  await row(page, 'Arjun Menon').getByRole('link', { name: 'Arjun Menon', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Arjun Menon' })).toBeVisible();
  await expect(page.getByText('Chosen for interview: end this with a decision in the decision pack.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove from job: Arjun Menon' })).toHaveCount(0);
});

test('Scenario: Remove and Restore from the profile, with axe on its banner in light and dark', async ({
  page,
  context,
}) => {
  await openRanking(page);
  await row(page, 'Priya Nair').getByRole('link', { name: 'Priya Nair', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Priya Nair' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove from job: Priya Nair' }).click();
  await preview(page).getByRole('radio', { name: 'Not suitable for this job' }).check();
  await preview(page).getByRole('button', { name: 'Remove from job' }).click();
  await expect(page.getByText(`1 person removed from ${JOB}.`)).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText(/Removed \d{1,2} [A-Z][a-z]{2,} by Ayesha Perera · Not suitable for this job/),
  ).toBeVisible();
  for (const theme of themes) {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('button', { name: 'Restore to job: Priya Nair' })).toBeVisible();
    await expectAccessible(page);
  }
  await page.getByRole('button', { name: 'Restore to job: Priya Nair' }).click();
  await expect(page.getByText(`Priya Nair is back on ${JOB}.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove from job: Priya Nair' })).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on the remove preview and the Removed row (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await openRanking(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await row(page, 'Priya Nair').getByRole('button', { name: 'More actions for Priya Nair' }).click();
    await page.getByRole('button', { name: 'Remove from job: Priya Nair' }).click();
    await preview(page).getByRole('radio', { name: 'Other' }).check();
    await expectAccessible(page);
    await preview(page).getByRole('button', { name: 'Cancel' }).click();
    await removeDaniel(page, 'Wrong CV or duplicate');
    await page.getByLabel('Stage', { exact: true }).selectOption({ label: 'Stage: Removed' });
    await expect(row(page, 'Daniel Novak')).toContainText('Wrong CV or duplicate');
    await expectAccessible(page);
    await row(page, 'Daniel Novak').getByRole('button', { name: 'Restore to job: Daniel Novak' }).click();
    await expect(page.getByText(`Daniel Novak is back on ${JOB}.`)).toBeVisible();
  });
}
