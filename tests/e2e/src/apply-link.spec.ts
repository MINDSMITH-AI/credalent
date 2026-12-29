import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { formatDate } from '@credalent/i18n';
import { APPLICATIONS_TIME_ZONE, dayAsDate, dayIn, type Job, type JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-669 J1 step: Tariq (admin of "Approvals Co", seed.ts) opens the apply-link icon on Senior AI Engineer (approved
// scoring guide), reads the link, hides the job from candidates and shows it again, and sets its close day. Its own
// project, apart from the candidate site's specs, which count the listed jobs (playwright.config.ts). The popover's
// states and keyboard path are ApplyLinkPopover.test.tsx; the controller is useApplyLinkController.test.ts; what the
// listing holds, the audit and the refusal of an interviewer are tests/integration.

/** Runs `work` as Tariq on Senior AI Engineer, through the jobs contract. */
async function asTariq(work: (jobs: JobsContract, ctx: WorkspaceContext, job: Job) => Promise<void>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    // autoListing on, as the app runs where sending is on: showing a job then lists it.
    const jobs = createJobs(workspaces, audit, undefined, { autoListing: true });
    const [tariq] = await db.execute<{ id: string }>(
      sql`select id from identity."user" where email = 'tariq@example.com'`,
    );
    const userId = tariq?.id ?? '';
    await workspaces.withWorkspace({ userId }, (await workspaces.activeWorkspace(userId)) ?? '', async (ctx) => {
      const job = (await jobs.listJobs(ctx)).find((j) => j.title === 'Senior AI Engineer');
      if (!job) throw new Error('expected Senior AI Engineer');
      await work(jobs, ctx, job);
    });
  } finally {
    await db.$client.end();
  }
}

/** Lists Senior AI Engineer shown, or takes it off, so a retry starts where this one did. */
const setListed = (listed: boolean) =>
  asTariq((jobs, ctx, job) =>
    // Hiding first makes showing list a job that is approved but not yet listed (the seed approves without listing).
    jobs.hideJob(ctx, job.id).then(() => (listed ? jobs.showJob(ctx, job.id) : undefined)),
  );

test('Scenarios: read the link, hide the job from candidates and show it again, set the close day', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await setListed(true);
  const candidate = await browser.newContext();
  try {
    await signIn(page, { email: 'tariq@example.com' });
    await page.goto('/app/jobs');
    await page.getByRole('link', { name: 'Senior AI Engineer', exact: true }).click();
    const icon = page.getByRole('button', { name: 'Apply link and visibility' });
    await hydrated(icon);

    const visitor = await candidate.newPage();
    // Scenario: The icon opens the popover with the link, dates and toggle; no Publish anywhere.
    await icon.focus();
    await page.keyboard.press('Enter');
    const link = page.getByLabel('Link for candidates');
    await expect(link).toHaveValue(/\/jobs\/senior-ai-engineer-[^/]+\/apply$/);
    const apply = await link.inputValue();
    // Another workspace lists a job of the same title (seed.ts), so the list is read by this job's own address.
    const slug = new URL(apply).pathname.split('/')[2] ?? '';
    const onList = visitor.locator(`a[href*="/jobs/${slug}"]`);
    await expect(page.getByRole('switch', { name: 'Hide from candidates' })).not.toBeChecked();
    await expect(page.getByRole('button', { name: /publish/i })).toHaveCount(0);
    await expectAccessible(page);

    // Scenario: Hiding takes the job off /jobs; its link still opens. Showing lists it again.
    await visitor.goto('/jobs');
    await expect(onList.first()).toBeVisible();
    await page.getByRole('switch', { name: 'Hide from candidates' }).check();
    await expect(page.getByRole('switch', { name: 'Hide from candidates' })).toBeChecked();
    await expect(async () => {
      await visitor.goto('/jobs');
      // Short, so a list read just before the switch was stored is loaded again, not watched for 30 seconds.
      await expect(onList).toHaveCount(0, { timeout: 2000 });
    }).toPass();
    expect((await visitor.goto(apply))?.status()).toBe(200);
    await page.getByRole('switch', { name: 'Hide from candidates' }).uncheck();
    await expect(async () => {
      await visitor.goto('/jobs');
      await expect(onList.first()).toBeVisible({ timeout: 2000 });
    }).toPass();

    // Scenario: Setting the close day shows it on the header, in the workspace time zone.
    const close = dayIn(new Date(Date.now() + 20 * 86_400_000), APPLICATIONS_TIME_ZONE);
    await page.getByLabel('Applications close').fill(close);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      page.getByText(`Applications close ${formatDate(dayAsDate(close), 'en', APPLICATIONS_TIME_ZONE)}`),
    ).toBeVisible();
  } finally {
    await candidate.close();
    await setListed(false);
    await asTariq((jobs, ctx, { title, description, location, id }) =>
      jobs.updateJobDetails(ctx, id, {
        title,
        description,
        location,
        applicationsOpenOn: null,
        applicationsCloseOn: null,
      }),
    );
  }
});
