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

const row = (page: Page, title: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: title }) });

test('Scenario: The seeded workspace shows five jobs', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // AIV-P1-283: "Needs your action" counts My desk's cards for these jobs, at least the draft scoring guide to approve;
  // other specs on this database add more.
  for (const name of ['All 5', /^Needs your action [1-9]\d*$/, 'Scoring guide not approved 1'])
    await expect(page.getByRole('radio', { name })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  await expect(page.getByText('Every job runs on an approved scoring guide.', { exact: false })).toBeVisible();

  const sae = row(page, 'Senior AI Engineer');
  await expect(sae).toContainText('Engineering · DIFC, Dubai');
  await expect(sae.getByRole('cell')).toHaveText([
    'Senior AI EngineerEngineering · DIFC, Dubai',
    'Head of Engineering',
    // AIV-P1-283: the job header's current step; Round 1's interviews are under way (seed.ts).
    /^Round \d$/,
    // A count is the bare number; the Assessed header carries Observed (AIV-P1-383). AIV-P1-328: under it, the highest
    // score in the one notation.
    /^\d+Highest \d+ of 100(up to \d+ if claims hold)?$/,
    // AIV-P1-283: the assessed candidates with a backed competency, observed; none assessed is "Not yet available".
    /^(—Not yet available|\d+ of \d+)$/,
    'Approved',
    // AIV-P1-321: an approved job's next action is My desk's one rule, so it is a Desk action ("Request evidence from 3"), or
    // "Add CVs" (the button, AIV-P1-165) when nothing else waits.
    /^(Add CVs|Review top \d|Request evidence from \d+|Send shortlist|Decide Round 2|Open candidates)$/,
  ]);
  await expect(sae.getByRole('link', { name: 'Senior AI Engineer' })).toHaveAttribute(
    'href',
    /^\/app\/jobs\/[0-9a-f-]+\/candidates$/,
  );
});

test('Scenario: A job without an approved scoring guide is not assessed', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await expect(row(page, 'Senior Product Designer').getByRole('cell')).toHaveText([
    'Senior Product DesignerDesign · Abu Dhabi',
    'Design Director',
    // AIV-P1-283: the job header's current step, not the stored "Writing the scoring guide".
    'Scoring guide',
    // AIV-P1-165: a zero count is "0", with no "Observed" chip; AIV-P1-328: no score, and it says why.
    '0No one assessed yet',
    'Starts after scoring guide approval',
    'Draft, needs approval',
    'Approve the scoring guide',
  ]);
  await expect(
    row(page, 'Senior Product Designer').getByRole('link', { name: 'Approve the scoring guide' }),
  ).toHaveAttribute('href', /\/rubric$/);
  await expect(
    row(page, 'Senior Product Designer').getByRole('link', { name: 'Senior Product Designer' }),
  ).toHaveAttribute('href', /\/rubric$/);
});

// mutation check: made the rubricNotApproved filter match every row -> this test failed (the tab read "Scoring guide not approved 5")
test('Scenario: Filter to rubrics not approved, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'All 5' })).toBeChecked();
  await hydrated(page.getByRole('radio', { name: 'All 5' }));
  // The intro's two definitions (AIV-P1-383) and the header's Add a job link come before the filter in the tab order.
  await page.getByRole('button', { name: 'What is a scoring guide?' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'What is Observed?' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Add a job' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'All 5' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Scoring guide not approved 1' })).toBeChecked();
  await expect(page).toHaveURL(/\?filter=rubricNotApproved$/);
  const links = page.getByRole('table', { name: 'Jobs' }).getByRole('link');
  await expect(links).toHaveText(['Senior Product Designer', 'Approve the scoring guide']);
  await page.reload();
  await expect(links).toHaveText(['Senior Product Designer', 'Approve the scoring guide']);
  // Tab moves on from the tabs into the table, to the job's link.
  await page.getByRole('radio', { name: 'Scoring guide not approved 1' }).focus();
  await page.keyboard.press('Tab');
  await expect(links.first()).toBeFocused();
});

test('Scenario: Empty workspace', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/jobs');
  await expect(page.getByText('No jobs yet. Add a job to define what it needs.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a job' })).toHaveAttribute('href', '/app/jobs/new');
  await expect(page.getByRole('radio')).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on Jobs, populated and empty (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: AP });
    await page.goto('/app/jobs');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('radio', { name: 'All 5' })).toBeVisible();
    await expectAccessible(page);
    // The stage, evidence and needs-your-action figures move with what other specs on this database do (AIV-P1-283), and
    // so does a next action read from My desk ("Request evidence from 3", AIV-P1-321); a next action that is a button stays.
    const table = page.getByRole('table', { name: 'Jobs' });
    await expect(page).toHaveScreenshot(`jobs-list-${theme}.png`, {
      fullPage: true,
      mask: [
        table.locator('tbody td:nth-child(3), tbody td:nth-child(5)'),
        table.locator('tbody td:nth-child(7)').filter({ hasNot: page.getByRole('link') }),
        page.getByRole('radio', { name: /^Needs your action/ }),
      ],
    });
    await context.clearCookies({ name: '__Host-credalent-session' });
    await signIn(page, { email: 'nadia@example.com' });
    await page.goto('/app/jobs');
    await expect(page.getByText('No jobs yet. Add a job to define what it needs.')).toBeVisible();
    await expectAccessible(page);
  });
}

// AIV-P1-283 "A hiring owner sees only granted jobs": Head of Engineering is granted Senior AI Engineer, and their row
// reads the same stage as AP's.
test('Scenario: A hiring owner sees only granted jobs, with the same stage and counts', async ({ page, context }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Read once the row is drawn: read straight after the navigation it came back empty (run 48262049437).
  await expect(row(page, 'Senior AI Engineer')).toHaveCount(1);
  // Stage, Assessed and Evidence found; the hiring owner's Next action is read, not a button.
  const cells = (p: Page) =>
    row(p, 'Senior AI Engineer')
      .getByRole('cell')
      .evaluateAll((all) => all.slice(2, 5).map((cell) => cell.textContent));
  const adminSees = await cells(page);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto('/app/jobs');
  await expect(row(page, 'Senior AI Engineer')).toHaveCount(1);
  expect(await cells(page)).toEqual(adminSees);
  // Head of Engineering is granted the jobs they own (seed.ts), never Senior Product Manager, Payments.
  await expect(row(page, 'Senior Product Manager, Payments')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^All \d+$/ })).not.toHaveAccessibleName('All 5');
});

// AIV-P1-283 "Needs your action matches My desk": a workspace of its own whose one job has a scoring guide to approve,
// so My desk's cards are all this job's; the Jobs list's count is My desk's.
test('Scenario: Needs your action matches My desk', async ({ page }) => {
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
  await page.goto('/app');
  const lead = page.getByText(/\. \d+ things? needs? you today\./);
  await expect(lead).toBeVisible();
  const desk = Number(/\. (\d+) thing/.exec((await lead.textContent()) ?? '')?.[1]);
  expect(desk).toBeGreaterThan(0);
  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: `Needs your action ${desk}` })).toBeVisible();
});
