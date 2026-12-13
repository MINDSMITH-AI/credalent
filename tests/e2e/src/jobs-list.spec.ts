import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-006: AP's workspace "Demo" has the five demo jobs (seed.ts); Nadia's workspace has none. Not Alex's
// "Demo Hiring Co", where the add-job spec adds jobs.
const AP = 'ap@example.com';

// AIV-P1-507: each job is a card (an article); its title is the card's link.
const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title, exact: true }) });

test('Scenario: The seeded workspace draws a card per active job', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Four approved jobs are Active and the draft scoring guide is under Drafts (seed.ts).
  for (const name of ['Active 4', 'Drafts 1', 'Closed 0'])
    await expect(page.getByRole('radio', { name })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a job' })).toHaveAttribute('href', '/app/jobs/new');
  // The assistant strip: its question and the two tools an agent would call.
  await expect(page.getByRole('button', { name: 'Which job is furthest behind?' })).toBeVisible();
  for (const tool of ['list_jobs', 'create_job_draft'])
    await expect(page.getByText(tool, { exact: true })).toBeVisible();

  const sae = card(page, 'Senior AI Engineer');
  await expect(sae).toContainText('Engineering · DIFC, Dubai');
  // The mini pipeline's four stages, each a link to that stage of the job.
  await expect(sae.getByRole('listitem')).toHaveText([
    /^\d+ Applied$/,
    /^\d+ Evidence$/,
    /^—\s?Not yet available Interview$/,
    /^—\s?Not yet available Decision$/,
  ]);
  // The evidence percentage counts backed people only and states its basis; none assessed is "Not yet available".
  await expect(sae.getByText('backed by evidence')).toBeVisible();
  await expect(sae.getByText('Observed', { exact: true })).toBeVisible();
  await expect(
    sae.getByRole('img', { name: /^\d+% of the \d+ assessed people? (has|have) a competency backed by evidence/ }),
  ).toBeVisible();
  // The pace chip always carries a word.
  await expect(
    sae.getByText(/^(Nothing waiting on you|Needs your action|Just opened|Scoring guide not approved)$/),
  ).toBeVisible();
  // AIV-P1-283: the job header's current step; Round 1's interviews are under way (seed.ts).
  await expect(sae).toContainText(/Stage\s*Round \d/);
  await expect(sae.getByRole('link', { name: 'Senior AI Engineer' })).toHaveAttribute(
    'href',
    /^\/app\/jobs\/[0-9a-f-]+\/candidates$/,
  );
});

test('Scenario: A job without an approved scoring guide is a draft, and is not assessed', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs?filter=drafts');
  const draft = card(page, 'Senior Product Designer');
  await expect(draft).toContainText('Design · Abu Dhabi');
  await expect(draft.getByText('Scoring guide not approved')).toBeVisible();
  // No ring before approval: nothing is assessed, and it says so (AGENTS.md 1.7).
  await expect(draft.getByRole('img')).toHaveCount(0);
  await expect(draft.getByText('Not yet available').first()).toBeAttached();
  await expect(draft.getByRole('link', { name: 'Approve the scoring guide' })).toHaveAttribute('href', /\/rubric$/);
  await expect(draft.getByRole('link', { name: 'Senior Product Designer' })).toHaveAttribute('href', /\/rubric$/);
});

// mutation check: made the drafts filter match every row -> this test failed (the tab read "Drafts 5")
test('Scenario: Filter to drafts, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'Active 4' })).toBeChecked();
  await hydrated(page.getByRole('radio', { name: 'Active 4' }));
  await page.getByRole('radio', { name: 'Active 4' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Drafts 1' })).toBeChecked();
  await expect(page).toHaveURL(/\?filter=drafts$/);
  const titles = page.getByRole('article').getByRole('heading');
  await expect(titles).toHaveText(['Senior Product Designer']);
  await page.reload();
  await expect(titles).toHaveText(['Senior Product Designer']);
  // Tab moves on from the tabs into the first card, to the job's link.
  await page.getByRole('radio', { name: 'Drafts 1' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('article').getByRole('link').first()).toBeFocused();
});

test('Scenario: Empty workspace', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/jobs');
  await expect(page.getByRole('heading', { name: 'No jobs yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a job' }).first()).toHaveAttribute('href', '/app/jobs/new');
  await expect(page.getByRole('radio')).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on Jobs, populated and empty (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: AP });
    await page.goto('/app/jobs');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('radio', { name: 'Active 4' })).toBeVisible();
    await expectAccessible(page);
    // The stage, evidence and pace figures move with what other specs on this database do (AIV-P1-283), and so does a
    // next action read from My desk (AIV-P1-321): the cards' facts and rings are masked, the layout stays.
    await expect(page).toHaveScreenshot(`jobs-list-${theme}.png`, {
      fullPage: true,
      mask: [
        page.getByRole('article').locator('dl'),
        page.getByRole('article').getByRole('img'),
        page.getByRole('article').getByRole('listitem'),
        page.getByRole('article').getByText(/^(Nothing waiting on you|Needs your action|Just opened)$/),
        page.getByRole('radio', { name: /^Active / }),
      ],
    });
    await context.clearCookies({ name: '__Host-credalent-session' });
    await signIn(page, { email: 'nadia@example.com' });
    await page.goto('/app/jobs');
    await expect(page.getByRole('heading', { name: 'No jobs yet' })).toBeVisible();
    await expectAccessible(page);
  });
}

// AIV-P1-283 "A hiring owner sees only granted jobs": Head of Engineering is granted Senior AI Engineer, and their row
// reads the same stage as AP's.
test('Scenario: A hiring owner sees only granted jobs, with the same stage and counts', async ({ page, context }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Read once the row is drawn: read straight after the navigation it came back empty (run 48262049437).
  await expect(card(page, 'Senior AI Engineer')).toHaveCount(1);
  // The stage line; the hiring owner's next action is read, not a button.
  const cells = (p: Page) => card(p, 'Senior AI Engineer').locator('dl > div').first().textContent();
  const adminSees = await cells(page);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto('/app/jobs');
  await expect(card(page, 'Senior AI Engineer')).toHaveCount(1);
  expect(await cells(page)).toEqual(adminSees);
  // Head of Engineering is granted the jobs they own (seed.ts), never Senior Product Manager, Payments.
  await expect(card(page, 'Senior Product Manager, Payments')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^Active \d+$/ })).not.toHaveAccessibleName('Active 4');
});

// A workspace of its own whose one job has a scoring guide to approve: it is a draft, and its card says the guide comes first.
test('Scenario: A job My desk holds a card for is a draft with its scoring guide first', async ({ page }) => {
  const email = `needs.${Date.now()}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(email, `Needs ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const jobs = createJobs(workspaces, createAudit(db));
      const job = await jobs.createJob(ctx, {
        title: 'Senior QA Automation Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior QA Automation Engineer, synthetic e2e job with a scoring guide to approve.',
        hiringOwnerUserId: null,
        synthetic: true,
      });
      await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable test suites.',
        competencies: [
          {
            name: 'Test automation',
            evidenceExpected: 'Evidence of test automation',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
    });
  } finally {
    await db.$client.end();
  }
  await signIn(page, { email });
  await page.goto('/app/jobs?filter=drafts');
  await expect(card(page, 'Senior QA Automation Engineer').getByText('Scoring guide not approved')).toBeVisible();
});
