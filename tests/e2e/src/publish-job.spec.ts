import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { expectRefused, whileDemoted } from './refused.ts';

// AIV-P1-015 J1 step: Tariq (admin of "Approvals Co", seed.ts) previews, publishes, views and unpublishes Senior AI
// Engineer (approved rubric, AED 35,000 to 48,000) from its scoring guide page; Senior Product Designer has only a draft. Its
// own project, apart from the candidate site's specs, which count the listed jobs (playwright.config.ts). What
// the listing holds (the allow-list), the audit and the events are tests/integration jobs.test.ts.

async function openRubric(page: Page, title: string) {
  await page.goto('/app/jobs');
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
  await openRubric(page, 'Senior Product Designer');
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

/** Lists Senior AI Engineer or takes it off, through the jobs contract, so a retry starts where this one did. */
async function setListed(listed: boolean) {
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
      const id = (await jobs.listJobs(ctx)).find((j) => j.title === 'Senior AI Engineer')?.id ?? '';
      if (listed) await jobs.publishJob(ctx, id, { publicDescriptor: 'An AI product studio' });
      else await jobs.unpublishJob(ctx, id);
    });
  } finally {
    await db.$client.end();
  }
}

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
    await expect(preview.getByRole('alert')).toHaveText('That did not go through. Nothing was changed.');
    await expect(descriptor).toHaveValue('A Gulf fintech building AI for merchants');
    expect(await stored(PUBLICATION)).toEqual(before);
  });
});
