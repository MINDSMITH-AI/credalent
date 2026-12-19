import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { syntheticUser } from './workspaces.ts';

// AIV-P1-105, a step of J2: Evidence by competency for Senior AI Engineer in AP's workspace "Demo" (seed.ts). The seed's
// eight ranked candidates, not the artboard's 64: Sara's cells follow her seeded evidence (Strong, Strong, Medium,
// Medium, Medium, Claim only), Omar's result cites nothing yet ("No evidence yet" throughout) and his request went quiet. Other
// specs on this database draft or send requests and assess people, so those lines and counts take any value. An
// interviewer granted the job is added here, in AP's workspace: signing in as a seeded member would
// rename them to the mocked tenant's name, which other specs read.
const AP = 'ap@example.com';

let interviewer: string;

test.beforeAll(async () => {
  interviewer = `rami+evidence-${Date.now()}@example.com`;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const [ap] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const apId = ap?.id ?? '';
    const workspaceId = (await workspaces.activeWorkspace(apId)) ?? '';
    for (const [email, role] of [[interviewer, 'interviewer']] as const) {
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

const people = (page: Page) => page.getByRole('list', { name: 'Evidence by candidate, biggest gap first' });
const row = (page: Page, name: string) => people(page).getByRole('listitem').filter({ hasText: name });

test('Scenario: The list and panel for Senior AI Engineer', async ({ page }) => {
  await signIn(page, { email: AP });
  await openEvidence(page);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent');
  // Every candidate is listed, ten a page: lower-ranked ones are never hidden (AGENTS.md 1.5).
  // The visible one: the collapsed authorship checks hold a pager of their own (AIV-P1-694).
  const range = page.getByText(/^1–\d+ of \d+$/).filter({ visible: true });
  expect(Number(/of (\d+)$/.exec((await range.textContent()) ?? '')?.[1])).toBeGreaterThanOrEqual(8);
  await expect(page.getByRole('combobox', { name: 'Sort' })).toContainText('Biggest evidence gap first');
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('Omar');
  await row(page, 'Omar Al Suwaidi')
    .getByRole('button', { name: /Omar Al Suwaidi/ })
    .click();
  // The panel states the request's line and offers the one action for its state; Omar's request went quiet.
  const panel = page.getByRole('article', { name: 'Omar Al Suwaidi' });
  await expect(panel).toContainText('Sent Tue 10 Nov · no reply');
  await expect(panel.getByRole('link', { name: /^View status of Omar Al Suwaidi/ })).toBeVisible();
  await expectAccessible(page);
});

test('Scenario: A candidate opens their evidence, by keyboard', async ({ page }) => {
  await signIn(page, { email: AP });
  const jobId = await openEvidence(page);
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('Huda');
  // The row is chosen by keyboard (a key press before the page hydrates is lost, so it is repeated until the panel shows).
  const choose = row(page, 'Huda Al Mansoori').getByRole('button', { name: /Huda Al Mansoori/ });
  await expect(async () => {
    await choose.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('article', { name: 'Huda Al Mansoori' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  const link = page
    .getByRole('article', { name: 'Huda Al Mansoori' })
    .getByRole('link', { name: 'Open the full profile' });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/candidates/[0-9a-f-]+\\?job=${jobId}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Huda Al Mansoori' })).toBeVisible();
});

test('Scenario: Interviewers do not see other candidates evidence', async ({ page }) => {
  await signIn(page, { email: AP });
  const jobId = await openEvidence(page);
  await page.context().clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: interviewer });
  // The page streams behind its loading state, so the refusal is the 403 page's content, not the response status.
  const response = await page.goto(`/app/jobs/${jobId}/evidence`);
  // SAFETY: mutation check: `evidence.matrix` replaced by `candidate.view` in assessment's evidenceByCompetency -> this test failed (the matrix rendered)
  await expect(page.getByText('Ask your workspace admin.', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Evidence by candidate, biggest gap first' })).toHaveCount(0);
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
