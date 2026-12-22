import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-011, AIV-P1-100: AP's workspace "Demo" (seed.ts). Senior AI Engineer has version 2 approved; Senior Product
// Designer has a draft. Other specs on this database add, assess and interview people, so counts take any number.
const AP = 'ap@example.com';

/** Opens a job from the Jobs list and returns its id. */
async function openJob(page: Page, title: string) {
  // Senior Product Designer has only a draft scoring guide, so its card is under Drafts.
  await page.goto(title === 'Senior Product Designer' ? '/app/jobs?filter=drafts' : '/app/jobs');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  return /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
}

const stages = (page: Page) => page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link');

test("Scenario: Senior AI Engineer's stages", async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/candidates`);
  // The count is assessment's (AIV-P1-099); other specs on this database may have assessed candidates, so any number.
  // The hiring owner's "Change" button sits inline after the name (AIV-P1-337), so it is part of the line's text.
  await expect(page.getByRole('main')).toContainText(
    /Engineering · DIFC, Dubai · Hiring owner: Head of Engineering\s*Change\s*· \d+ candidates? assessed/,
  );
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  // One line per step (AIV-P1-255): a short label, its count, and its state in words for a screen reader ("Done",
  // AIV-P1-172). Other specs on this database may add applicants, assess them, submit scorecards or build packs, so
  // those steps take any count.
  await expect(stages(page)).toHaveText([
    '1. Scoring guide Done',
    /^2\. Add CVs( \d+ ·)? (Now|Done)$/,
    /^3\. Evidence( \d+ assessed ·)? (Now|Done|In progress|Not started)$/,
    // Every step carries its number and its state word; Ranking is a view, so it is never Done (AIV-P1-479).
    /^4\. Ranking( \d+ ranked ·)? (Now|In progress|Not started)$/,
    // Sara's Round 1 scorecard is in and Daniel's and Priya's are to come (seed.ts): the step names the latest round.
    // Calibrate left the bar (owner, 19 Dec 2026): "Calibrate with AI" is on Ranking.
    /^5\. Interviews Round \d · (Now|Done|Not started)$/,
    /^6\. Decision (Not started|Now|In progress|Done)$/,
  ]);
  await expectAccessible(page);
});

test('Scenario Outline: Each stage opens its page', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  for (const [stage, segment] of [
    ['Scoring guide', 'rubric'],
    ['Add CVs', 'import'],
    ['Evidence', 'evidence'],
    ['Ranking', 'candidates'],
    // AIV-P1-337: the Interviews step keeps its name; the latest round is a count after it.
    ['Interviews', 'interviews'],
    ['Decision', 'pack'],
  ] as const) {
    await stages(page)
      .filter({ hasText: new RegExp(`^\\d\\. ${stage}`) })
      .click();
    // The URL changes when the page's render arrives; a `next dev` rebuild mid-run outlasts 5 s on a CI runner.
    await expect(page).toHaveURL(`/app/jobs/${id}/${segment}`, { timeout: 30_000 });
  }
});

test('Scenario: A job waiting for approval', async ({ page }) => {
  await signIn(page, { email: AP });
  await openJob(page, 'Senior Product Designer');
  await expect(page.getByText('Draft, needs approval', { exact: true }).first()).toBeVisible();
  // People can be brought in before approval (AIV-P1-101); seed.ts gives this job none.
  // AIV-P1-255: the first step has no "Draft, version 1" line; a later step says why it waits in its accessible name,
  // and draws an empty ring (no tick, no number).
  // AIV-P1-479: Evidence, Ranking and Decision are locked with a lock icon and the reason; Add CVs and
  // Interviews are open.
  await expect(stages(page).nth(0)).toHaveAccessibleName('1. Scoring guide Now');
  await expect(stages(page).nth(1)).toHaveAccessibleName('2. Add CVs Open before approval');
  await expect(stages(page).nth(2)).toHaveAccessibleName('3. Evidence Locked');
  await expect(stages(page).nth(3)).toHaveAccessibleName('4. Ranking Locked');
  await expect(stages(page).nth(4)).toHaveAccessibleName('5. Interviews Open before approval');
  await expect(stages(page).nth(5)).toHaveAccessibleName('6. Decision Locked');
  // A stage not reached stays reachable and says why it is empty.
  await stages(page).nth(3).click();
  await expect(page).toHaveURL(/\/candidates$/);
  await expect(page.getByText('No approved scoring guide yet.', { exact: false })).toBeVisible();
  // AIV-P1-479: the page says why, once, and never spins on "Loading the ranking…".
  await expect(page.getByText('Starts once the scoring guide is approved.', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Loading the ranking…')).toHaveCount(0);
});

test('Scenario: Unknown or other-workspace job', async ({ page, context }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await context.clearCookies({ name: '__Host-credalent-session' });
  // Alex runs "Demo Hiring Co", another workspace.
  await signIn(page, { email: 'alex@example.com' });
  const response = await page.goto(`/app/jobs/${id}/rubric`);
  expect(response?.status()).toBe(404);
  await expect(page.getByText('This job does not exist or you do not have access.')).toBeVisible();
  expect((await page.goto('/app/jobs/not-a-job/rubric'))?.status()).toBe(404);
  // An interviewer, who sees only granted jobs, is refused instead.
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'rami@example.com' });
  expect((await page.goto(`/app/jobs/${id}/rubric`))?.status()).toBe(403);
});

// AIV-P1-165 Scenario: Assigning a hiring owner does not nag a solo recruiter. A fresh workspace of its own, so the
// seed's stay as they are; the job is added through the contract (no drafting needed for the header). That assigning
// sends no email is apps/web/src/server/notifications.test.ts and rubricEmails.test.ts.
test('Scenario: Assigning a hiring owner does not nag a solo recruiter', async ({ page }) => {
  const solo = `solo.owner.${Date.now()}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(solo, `Solo owner ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  let jobId = '';
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const job = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      createJobs(workspaces, createAudit(db)).createJob(ctx, {
        title: 'Solo AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Solo AI Engineer, synthetic demo job.',
        hiringOwnerUserId: null,
        synthetic: true,
      }),
    );
    jobId = job.id;
    await signIn(page, { email: solo });
    await page.goto(`/app/jobs/${jobId}/description`);
    await expect(page.getByText(/Hiring owner: not assigned/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assign one' })).toHaveCount(0);
    // AIV-P1-680: no invite button in the header; "not assigned" is enough.
    await expect(page.getByRole('button', { name: 'Invite someone new' })).toHaveCount(0);

    const owner = await syntheticUser(db, `owner.${Date.now()}@example.com`);
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${owner}, 'hiring_owner', 'active')`),
    );
  } finally {
    await db.$client.end();
  }
  await page.reload();
  const assign = page.getByRole('button', { name: 'Assign one' });
  await expect(assign).toBeVisible();
});

// AIV-P1-279 "A hiring owner sees the same stepper on a granted job": Head of Engineering owns Senior AI Engineer and
// is not granted Senior Product Manager, Payments (seed.ts).
// SAFETY: mutation check: setJobScope always 'all' and authorize() allowing every action -> this test failed (job title on the page)
test('Scenario: A hiring owner sees the same stepper on a granted job', async ({ page, context }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  // The states, not the counts, which other specs on this database may move between the two reads.
  const names = () =>
    stages(page)
      .locator('[data-state]')
      .evaluateAll((marks) => marks.map((m) => m.getAttribute('data-state')));
  const recruiterSees = await names();
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior Product Manager, Payments' }).click();
  await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]+\//);
  const ungranted = /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto(`/app/jobs/${id}/candidates`);
  await expect(stages(page)).toHaveCount(6);
  expect(await names()).toEqual(recruiterSees);
  // AIV-P1-346: the 403 page never names the job she is not granted, in the page or the tab.
  const refused = await page.goto(`/app/jobs/${ungranted}/rubric`);
  expect(await page.locator('body').innerText()).not.toContain('Senior Product Manager');
  expect(await page.title()).not.toContain('Senior Product Manager');
  expect(refused?.status()).toBe(403);
  await expect(page.getByText('403', { exact: true })).toBeVisible();
});

// AIV-P1-712: the switcher keeps the step, and falls back with a reason where the destination is locked.
test('Scenario: Switching jobs keeps the step and explains a fall back', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/interviews`);
  await page.getByRole('button', { name: 'Switch job' }).click();
  await page.getByRole('combobox', { name: 'Search jobs' }).fill('Product Designer');
  await page.keyboard.press('Enter');
  // Its scoring guide is a draft: Interviews is open before approval, so the step is kept.
  await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]+\/interviews$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Senior Product Designer' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Stages of this job' }).locator('[aria-current="page"]'),
  ).toContainText('Interviews');
  // From Evidence, which a draft locks, it lands on the scoring guide and says why.
  await page.goto(`/app/jobs/${id}/evidence`);
  await page.getByRole('button', { name: 'Switch job' }).click();
  await page.getByRole('option', { name: /Senior Product Designer/ }).click();
  await expect(page).toHaveURL(/\/rubric\?locked=evidence$/);
  await expect(page.getByText('Evidence starts once the scoring guide is approved.')).toBeVisible();
});
