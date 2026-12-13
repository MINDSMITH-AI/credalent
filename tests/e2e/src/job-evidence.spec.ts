import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { syntheticUser } from './workspaces.ts';

// AIV-P1-105, a step of J2: Evidence by competency for Senior AI Engineer in AP's workspace "Demo" (seed.ts). The seed's
// eight ranked candidates, not the artboard's 64: Sara's cells follow her seeded evidence (Strong, Strong, Medium,
// Medium, Medium, Claim only), Omar's result cites nothing yet ("No evidence yet" throughout) and his request went quiet. Other
// specs on this database draft or send requests and assess people, so those lines and counts take any value. An
// interviewer and a hiring owner granted the job are added here, in AP's workspace: signing in as a seeded member would
// rename them to the mocked tenant's name, which other specs read.
const AP = 'ap@example.com';
const COLUMNS = ['Candidate', 'CV covers', 'Backed', 'To verify', '6 skills', 'Request', 'Actions'];

let interviewer: string;
let owner: string;

test.beforeAll(async () => {
  interviewer = `rami+evidence-${Date.now()}@example.com`;
  owner = `hana+evidence-${Date.now()}@example.com`;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const [ap] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const apId = ap?.id ?? '';
    const workspaceId = (await workspaces.activeWorkspace(apId)) ?? '';
    for (const [email, role] of [
      [interviewer, 'interviewer'],
      [owner, 'hiring_owner'],
    ] as const) {
      const userId = await syntheticUser(db, email);
      await withWorkspace(db, workspaceId, (tx) =>
        tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
          values (${workspaceId}, ${userId}, ${role}, 'active')`),
      );
      await workspaces.withWorkspace({ userId: apId }, workspaceId, async (ctx) => {
        const [job] = await ctx.tx.execute<{ id: string }>(
          sql`select id from jobs.job where title = 'Senior AI Engineer' and workspace_id = ${workspaceId}`,
        );
        await workspaces.grantJobAccess(ctx, { userId, jobId: job?.id ?? '' });
      });
      await workspaces.switchWorkspace({ userId }, workspaceId);
    }
  } finally {
    await db.$client.end();
  }
});

/** Opens the job from the Jobs list, then its Evidence stage; returns the job id. */
async function openEvidence(page: Page, title = 'Senior AI Engineer') {
  await page.goto(title === 'Senior Product Designer' ? '/app/jobs?filter=drafts' : '/app/jobs');
  await page.getByRole('link', { name: title }).click();
  await page
    .getByRole('navigation', { name: 'Stages of this job' })
    .getByRole('link', { name: /^\d\. Evidence/ })
    .click();
  await expect(page).toHaveURL(/\/evidence$/);
  return /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
}

const matrix = (page: Page) => page.getByRole('table', { name: 'Evidence by candidate, biggest gap first' });
const row = (page: Page, name: string) => matrix(page).getByRole('row').filter({ hasText: name });

test('Scenario: The table for Senior AI Engineer', async ({ page }) => {
  await signIn(page, { email: AP });
  await openEvidence(page);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent');
  await expect(page.getByRole('heading', { level: 2, name: 'Every candidate, biggest gap first' })).toBeVisible();
  // Four tiles, each with its basis; the figures move with the seed, so only their words are read.
  for (const label of ['CVs cover the job', 'is backed', 'not asked yet', 'requests sent'])
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  await expect(page.getByText('Observed', { exact: true })).toHaveCount(4);
  for (const name of COLUMNS) await expect(matrix(page).getByRole('columnheader', { name })).toBeVisible();
  // Sara's cells (Strong x5 backed, one claim): one square per skill, a claim hatched.
  const sara = row(page, 'Sara Al Qahtani');
  const squares = sara.getByRole('img', { name: /^Skills, heaviest first: .*Claimed in the CV/ });
  await expect(squares.locator('i')).toHaveCount(6);
  await expect(squares.locator('.score-hatch')).toHaveCount(1);
  // Other specs draft or send Sara's request.
  await expect(sara).toContainText(/Not sent|Not needed|Draft ready|Sent [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}/);
  // Every candidate is listed: lower-ranked ones are never hidden (AGENTS.md 1.5).
  expect(await matrix(page).getByRole('row').count()).toBeGreaterThanOrEqual(9);
  const omar = row(page, 'Omar Al Suwaidi');
  await expect(omar.getByRole('img', { name: /^Skills/ }).locator('i[title$="Not mentioned"]')).toHaveCount(6);
  await expect(omar).toContainText('Sent Tue 10 Nov · no reply');
});

test('Scenario: A claim is a gap, not a failure', async ({ page }) => {
  await signIn(page, { email: AP });
  await openEvidence(page);
  // Backed counts backed work only (AGENTS.md 1.6): Sara's claim adds to CV covers and not to Proven.
  await expect(row(page, 'Sara Al Qahtani')).not.toContainText(/\b0 pts/);
  await expect(matrix(page)).not.toContainText(/fail/i);
  await expect(matrix(page).locator('[class*="err"]')).toHaveCount(0);
});

test('Scenario: The filters and the row selection', async ({ page }) => {
  await signIn(page, { email: AP });
  await openEvidence(page);
  await page.getByText('Asked, waiting', { exact: false }).first().click();
  // Omar's request went quiet: asked, waiting.
  await expect(row(page, 'Omar Al Suwaidi')).toBeVisible();
  await expect(row(page, 'Huda Al Mansoori')).toHaveCount(0);
  await page.getByText('Everyone', { exact: false }).first().click();
  await expect(row(page, 'Huda Al Mansoori')).toBeVisible();
  const huda = page.getByRole('checkbox', { name: 'Select Huda Al Mansoori' });
  await huda.focus();
  await page.keyboard.press('Space');
  await expect(huda).toBeChecked();
});

test('Scenario: A candidate opens their evidence, by keyboard', async ({ page }) => {
  await signIn(page, { email: AP });
  const jobId = await openEvidence(page);
  const link = row(page, 'Huda Al Mansoori').getByRole('link', { name: 'Open Huda Al Mansoori’s evidence' });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/candidates/[0-9a-f-]+\\?job=${jobId}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Huda Al Mansoori' })).toBeVisible();
});

test('Scenario: Before the rubric is approved', async ({ page }) => {
  await signIn(page, { email: AP });
  await openEvidence(page, 'Senior Product Designer');
  await expect(page.getByText('Starts once the scoring guide is approved.', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('Scenario: A hiring owner reads the matrix without the request column', async ({ page }) => {
  await signIn(page, { email: owner });
  await openEvidence(page);
  for (const name of ['Request', 'Select all'])
    await expect(matrix(page).getByRole('columnheader', { name: new RegExp(name) })).toHaveCount(0);
  await expect(matrix(page).getByRole('checkbox')).toHaveCount(0);
  // AIV-P1-333 "Roles": no row offers "Request evidence"; the server refuses a hiring owner's draft
  // (tests/integration/src/evidence-requests.test.ts).
  await expect(page.getByRole('button', { name: /^Request evidence/ })).toHaveCount(0);
});

test('Scenario: Interviewers do not see other candidates evidence', async ({ page }) => {
  await signIn(page, { email: AP });
  const jobId = await openEvidence(page);
  await page.context().clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: interviewer });
  // The page streams behind its loading state, so the refusal is the 403 page's content, not the response status.
  const response = await page.goto(`/app/jobs/${jobId}/evidence`);
  // SAFETY: mutation check: `evidence.matrix` replaced by `candidate.view` in assessment's evidenceByCompetency -> this test failed (the matrix rendered)
  await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await response?.text()).not.toMatch(/Sara Al Qahtani|Omar Al Suwaidi/);
  // The job itself stays open to them: only the other candidates' evidence is refused.
  expect((await page.goto(`/app/jobs/${jobId}/rubric`))?.status()).toBe(200);
});

test("Scenario: Another workspace's job", async ({ page }) => {
  await signIn(page, { email: AP });
  const jobId = await openEvidence(page);
  await page.context().clearCookies({ name: '__Host-credalent-session' });
  // Alex runs "Demo Hiring Co", another workspace.
  await signIn(page, { email: 'alex@example.com' });
  expect((await page.goto(`/app/jobs/${jobId}/evidence`))?.status()).toBe(404);
  await expect(page.getByText('This job does not exist or you do not have access.')).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on Evidence (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openEvidence(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent');
    await expect(matrix(page)).toBeVisible();
    await expectAccessible(page);
  });
}
