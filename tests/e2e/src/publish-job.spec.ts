import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { formatDate } from '@credalent/i18n';
import { APPLICATIONS_TIME_ZONE, dayAsDate, dayIn, type Job, type JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { completeCandidateSignUp, newAddress, signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { expectRefused, whileDemoted } from './refused.ts';

// AIV-P1-015 J1 step: Tariq (admin of "Approvals Co", seed.ts) previews, publishes, views and unpublishes Senior AI
// Engineer (approved rubric, AED 35,000 to 48,000) from its scoring guide page; Senior Product Designer has only a draft. Its
// own project, apart from the candidate site's specs, which count the listed jobs (playwright.config.ts). What
// the listing holds (the allow-list), the audit and the events are tests/integration jobs.test.ts.

async function openRubric(page: Page, title: string, draft = false) {
  await page.goto(draft ? '/app/jobs?filter=drafts' : '/app/jobs');
  await page.getByRole('link', { name: title, exact: true }).click();
  await page.getByRole('link', { name: /^1\. Scoring guide/ }).click();
  await expect(page).toHaveTitle(`Scoring guide · ${title} · Credalent`);
}

const publishThis = (page: Page) => page.getByRole('button', { name: 'Publish this job' });

test('Scenarios: preview, cancel, publish, view the listing, unpublish', async ({ page, context, baseURL }) => {
  // One journey of five reloads and four axe scans takes about 30 s on a CI runner: longer than the default.
  test.setTimeout(90_000);
  // A retry must start unpublished: an attempt that stopped before Unpublish left the job listed (main, 10 Dec 2026).
  await setListed(false);
  await signIn(page, { email: 'tariq@example.com' });

  // Scenario: A job without an approved scoring guide cannot be published.
  await openRubric(page, 'Senior Product Designer', true);
  await expect(publishThis(page)).toBeDisabled();
  await expect(page.getByText('Publish after the scoring guide is approved.')).toBeVisible();

  // Scenario: Preview before publishing, then Cancel: still unpublished.
  await openRubric(page, 'Senior AI Engineer');
  await expect(
    page.getByText(
      'Not published. Only candidates you add can apply. Publishing lists this job on the candidate site so anyone ' +
        'can apply directly.',
    ),
  ).toBeVisible();
  // axe on the open preview, in each theme: the theme is read on load, so reload and open it again.
  const preview = page.getByRole('region', { name: 'Preview: what candidates will see' });
  for (const theme of themes) {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.reload();
    await hydrated(publishThis(page));
    await publishThis(page).focus();
    await page.keyboard.press('Enter');
    await expect(preview).toBeVisible();
    await expectAccessible(page);
  }
  await expect(preview).toContainText(
    'Shown: title, location, pay band, the two competencies and the level each needs.',
  );
  await expect(preview).toContainText('Hidden: weights, the client’s name, other candidates and all scores.');
  await expect(preview).toContainText('Applications arrive in your Inbox.');
  await preview.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(publishThis(page)).toBeFocused();
  await page.reload();
  await hydrated(publishThis(page)); // a click before React has hydrated the button is lost

  // Scenario: Publish.
  await publishThis(page).click();
  await page.getByLabel('How candidates see the employer').fill('An AI product studio');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Live on' })).toHaveText(
    'Live on the candidate site. New applications arrive in your Inbox.',
  );
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  for (const theme of themes) {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.reload();
    await expectAccessible(page);
  }

  // The public listing: title, location and pay band; no weight.
  // A click before hydration was lost after the reloads, and the scoring guide's own heading then passed the next line.
  const viewListing = page.getByRole('link', { name: 'View public listing' });
  await hydrated(viewListing);
  await viewListing.click();
  await page.waitForURL((url) => !url.pathname.endsWith('/rubric'));
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
  await expect(page.getByText('AED 35,000 to 48,000 a month')).toBeVisible();
  await expect(page.getByText('60%')).toHaveCount(0);
  const listing = page.url();

  // Scenario: Unpublish: the listing leaves the candidate site.
  await page.goBack();
  await hydrated(page.getByRole('button', { name: 'Unpublish' }));
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await expect(publishThis(page)).toBeVisible();
  await page.goto(listing);
  await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toHaveCount(0);
});

// AIV-P1-302: Tariq is made an interviewer with no job granted after the page loaded.
const PUBLICATION = sql`select published, public_descriptor from jobs.job where title = 'Senior AI Engineer'`;

/** Runs `work` as Tariq on Senior AI Engineer, through the jobs contract. */
async function asTariq(work: (jobs: JobsContract, ctx: WorkspaceContext, job: Job) => Promise<void>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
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

/** Lists Senior AI Engineer or takes it off, so a retry starts where this one did. */
const setListed = (listed: boolean) =>
  asTariq((jobs, ctx, job) =>
    listed
      ? jobs.publishJob(ctx, job.id, { publicDescriptor: 'An AI product studio' })
      : jobs.unpublishJob(ctx, job.id),
  );

/** Sets Senior AI Engineer's application days (AIV-P3-017), as "Edit job details" does. */
const setDays = (applicationsOpenOn: string | null, applicationsCloseOn: string | null) =>
  asTariq((jobs, ctx, { title, description, location, id }) =>
    jobs.updateJobDetails(ctx, id, { title, description, location, applicationsOpenOn, applicationsCloseOn }),
  );

// SAFETY: mutation check: removed the not_found redirect in publishListing -> this test failed (no redirect)
test('Scenario: A refused "Unpublish" shows the No access page and the job stays published', async ({ page }) => {
  await setListed(true);
  try {
    await signIn(page, { email: 'tariq@example.com' });
    await openRubric(page, 'Senior AI Engineer');
    const unpublish = page.getByRole('button', { name: 'Unpublish' });
    await expect(unpublish).toBeVisible();
    await expectRefused(page, 'tariq@example.com', PUBLICATION, () => unpublish.click());
  } finally {
    await setListed(false);
  }
});

// SAFETY: mutation check: made publishListing redirect on publish too -> this test failed (the preview was gone)
test('Scenario: A refused "Publish" keeps the preview, its message and what was typed', async ({ page }) => {
  await setListed(false);
  await signIn(page, { email: 'tariq@example.com' });
  await openRubric(page, 'Senior AI Engineer');
  await hydrated(publishThis(page));
  await publishThis(page).click();
  const preview = page.getByRole('region', { name: 'Preview: what candidates will see' });
  const descriptor = preview.getByLabel('How candidates see the employer');
  await descriptor.fill('A Gulf fintech building AI for merchants');
  await whileDemoted('tariq@example.com', async (stored) => {
    const before = await stored(PUBLICATION);
    expect(before.rows).toMatchObject([{ published: false }]);
    await preview.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(preview.getByRole('alert')).toHaveText('That did not go through.');
    await expect(descriptor).toHaveValue('A Gulf fintech building AI for merchants');
    expect(await stored(PUBLICATION)).toEqual(before);
  });
});

/** A day as the pages write it: "31 December 2026". */
const words = (day: string) => formatDate(dayAsDate(day), 'en', APPLICATIONS_TIME_ZONE);

// AIV-P3-017, J1 step 5 and J5: when public applications open and close. The app's clock is the real one, so the days
// are counted from today in Dubai. Set in the preview, seen on the job header and the public page; a form opened before
// the close day is refused after it; the closed page; extended in "Edit job details". The clock at each boundary, the
// audit and the database rule are tests/integration public-jobs.test.ts and apply.test.ts.
test('Scenarios: set the days in the preview, the closed page, a late send refused, extend', async ({
  page,
  browser,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const today = dayIn(new Date(), APPLICATIONS_TIME_ZONE);
  const plus = (days: number) =>
    new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  await setListed(false);
  await setDays(null, null);
  const candidate = await browser.newContext();
  try {
    await signIn(page, { email: 'tariq@example.com' });
    await openRubric(page, 'Senior AI Engineer');
    await hydrated(publishThis(page));

    // Scenario: Set the dates when publishing, by keyboard; nothing changes before "Publish". axe on the preview with
    // its day fields, in each theme: the theme is read on load, so reload and open it again.
    const preview = page.getByRole('region', { name: 'Preview: what candidates will see' });
    for (const theme of themes) {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.reload();
      await hydrated(publishThis(page));
      await publishThis(page).focus();
      await page.keyboard.press('Enter');
      await expect(preview.getByLabel('Applications close')).toBeVisible();
      await expectAccessible(page);
    }
    await preview.getByLabel('How candidates see the employer').fill('An AI product studio');
    await page.keyboard.press('Tab');
    await expect(preview.getByLabel('Applications open')).toBeFocused();
    // Tab moves between a date field's own parts, so the close day is filled directly.
    await preview.getByLabel('Applications open').fill(plus(1));
    await preview.getByLabel('Applications close').fill(plus(20));
    await preview.getByRole('button', { name: 'Publish', exact: true }).click();
    // The header and the publish card: an icon and the words, until the open day.
    await expect(page.getByText(`Applications open ${words(plus(1))}`)).toHaveCount(2);
    const slug = (await page.getByRole('link', { name: 'View public listing' }).getAttribute('href')) ?? '';

    // Before the open day the address is no job.
    const visitor = await candidate.newPage();
    const caller = `10.58.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    await visitor.route(`${baseURL}/**`, (route) =>
      route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': caller } }),
    );
    expect((await visitor.goto(slug))?.status()).toBe(404);

    // Opened from today in "Edit job details": the job and its close day are public.
    await page.getByRole('button', { name: 'Edit job details' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit job details' });
    await dialog.getByLabel('Applications open').fill(plus(5));
    await dialog.getByLabel('Applications close').fill(plus(2));
    await dialog.getByRole('button', { name: 'Save details' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('The closing day cannot be before the opening day.');
    await expectAccessible(page);
    await dialog.getByLabel('Applications open').fill(today);
    await dialog.getByLabel('Applications close').fill(plus(20));
    await dialog.getByRole('button', { name: 'Save details' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Applications close ${words(plus(20))}`)).toHaveCount(2);
    await visitor.goto(slug);
    await expect(visitor.getByText(`Applications close ${words(plus(20))}`)).toBeVisible();

    // Scenario: A form opened before the deadline is refused after it.
    await visitor.getByRole('link', { name: 'Apply for this job' }).click();
    await visitor.getByRole('main').getByRole('link', { name: 'Create free account' }).click();
    await completeCandidateSignUp(visitor, 'Priya Nair', newAddress('late'));
    await expect(visitor).toHaveURL(/\/apply$/);
    await visitor.getByRole('checkbox', { name: /^I agree that the hiring team/ }).check();
    await setDays(null, plus(-1));
    await visitor.getByRole('button', { name: 'Send application' }).click();
    await expect(visitor.getByRole('main').getByRole('alert')).toHaveText(
      `Applications for this job closed on ${words(plus(-1))}. Your application was not sent.`,
    );

    // Scenario: The job page after closing: no Apply, not indexed; light and dark.
    for (const theme of themes) {
      await candidate.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await visitor.goto(slug);
      await expect(visitor.getByText(`Applications closed on ${words(plus(-1))}`)).toBeVisible();
      await expect(visitor.getByRole('link', { name: 'Apply for this job' })).toHaveCount(0);
      await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expectAccessible(visitor);
    }

    // Scenario: Only public applications stop: the header says so; the job is still the recruiter's to work.
    for (const theme of themes) {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.reload();
      await expect(page.getByText('Applications closed', { exact: true })).toHaveCount(2);
      await expectAccessible(page);
    }
    await expect(page.getByRole('button', { name: 'Add CVs' })).toBeVisible();

    // Scenario: Extending the date reopens applications, at the same address.
    await hydrated(page.getByRole('button', { name: 'Edit job details' }));
    await page.getByRole('button', { name: 'Edit job details' }).click();
    await dialog.getByLabel('Applications close').fill(plus(20));
    await dialog.getByRole('button', { name: 'Save details' }).click();
    await expect(dialog).toBeHidden();
    await visitor.goto(slug);
    await expect(visitor.getByRole('link', { name: 'Apply for this job' })).toBeVisible();
  } finally {
    await candidate.close();
    await setListed(false);
    await setDays(null, null);
  }
});
