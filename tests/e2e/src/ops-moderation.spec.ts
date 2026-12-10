import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P5-026 (#530): /ops/moderation over job listings, and #189's line "the listing waits for a person's decision in
// moderation". Each run makes its own synthetic workspace (the ticket's Sample Logistics LLC, stamped) and publishes two
// flagged listings through the contracts. It runs in the "publish" project (playwright.config.ts): a published listing
// joins the candidate site, whose specs count its jobs. Each listing is unpublished by the end. OUTBOUND is on here, so
// each "Ask for a fix" or "Remove" queues the owner's email; nothing is delivered.

type Made = {
  workspace: string;
  workspaceId: string;
  owner: string;
  ownerUserId: string;
  jobs: Record<'warehouse' | 'fee' | 'forklift', { id: string; title: string }>;
};

/** The workspace, its owner and two published flagged listings, through the contracts as seed.ts makes the cast. */
async function flaggedListings(stamp: string): Promise<Made> {
  const owner = `sam.logistics+moderation-${stamp}@example.com`;
  const workspace = `Sample Logistics LLC ${stamp}`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(owner, workspace);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const publish = (title: string, description: string) =>
      workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
        const { id } = await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description,
          location: 'Jebel Ali, Dubai',
          synthetic: true,
        });
        const saved = await jobs.saveRubric(ctx, id, {
          successStatement: 'Runs the night shift.',
          competencies: [
            {
              name: 'Shift planning',
              evidenceExpected: 'A rota they ran',
              weightPercent: 100,
              levelNeeded: 3,
              type: 'mandatory',
              origin: 'from_description',
            },
          ],
        });
        const sent = await jobs.submitRubric(ctx, saved.id);
        await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
        await jobs.publishJob(ctx, id, { publicDescriptor: 'A logistics company in Jebel Ali' });
        return { id, title };
      });
    return {
      workspace,
      workspaceId,
      owner,
      ownerUserId: creatorUserId,
      jobs: {
        warehouse: await publish(`Warehouse Supervisor ${stamp}`, 'Send your CV with a recent photo. Age limit of 30.'),
        fee: await publish(`Logistics Coordinator ${stamp}`, 'Applicants pay a AED 200 processing fee.'),
        forklift: await publish(`Forklift Driver ${stamp}`, 'Photo required with every application.'),
      },
    };
  } finally {
    await db.$client.end();
  }
}

/** Takes the listings this spec left published off the candidate site, through the contract. */
async function unpublishAll({ jobs: listings, ownerUserId, workspaceId }: Made) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    await workspaces.withWorkspace({ userId: ownerUserId }, workspaceId, async (ctx) => {
      for (const { id } of Object.values(listings)) await jobs.unpublishJob(ctx, id);
    });
  } finally {
    await db.$client.end();
  }
}

/** The emails queued for a listing's moderation decision, caused by its job id: read inside its workspace, as the app does. */
async function moderationEmails({ workspaceId }: Made, jobId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ template: string }>(
        sql`select template from notifications.message where caused_by = ${jobId} and template = 'listing-moderated'`,
      ),
    );
  } finally {
    await db.$client.end();
  }
}

const jobHref = async (page: Page, title: string) => {
  await page.goto('/jobs');
  return (await page.getByRole('link', { name: title, exact: true }).first().getAttribute('href')) ?? '';
};
const card = (page: Page, name: string) => page.getByRole('region', { name });

for (const theme of themes) {
  test(`Feature: Moderation queue: decide by keyboard, Remove never deletes, and #189's search hold (${theme})`, async ({
    browser,
    page,
    context,
    baseURL,
    request,
  }) => {
    const stamp = `${theme}-${Date.now()}`;
    const made = await flaggedListings(stamp);
    try {
      const warehouse = `${made.jobs.warehouse.title} · ${made.workspace}`;
      const fee = `${made.jobs.fee.title} · ${made.workspace}`;
      const feeHref = await jobHref(page, made.jobs.fee.title);
      const warehouseHref = await jobHref(page, made.jobs.warehouse.title);

      // #189: before a person decides, the payment-flagged listing is held from search engines.
      await page.goto(feeHref);
      await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      expect(await (await request.get('/sitemap.xml')).text()).not.toContain(feeHref);

      // Scenario: Only operators: the owner gets the 403 page, and the queue is not shown.
      const owner = await browser.newContext({ baseURL: baseURL ?? '' });
      const ownerPage = await owner.newPage();
      await signIn(ownerPage, { email: made.owner });
      expect((await ownerPage.goto('/ops/moderation'))?.status()).toBe(403);
      await expect(ownerPage.getByText(made.jobs.warehouse.title)).toHaveCount(0);
      await owner.close();

      // Scenario: A listing that asks for a photo and an age limit.
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await signIn(page, { email: PIA });
      await page.goto('/ops/moderation');
      await expect(page.getByRole('heading', { level: 1, name: 'Moderation' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      // Scenario: Job listings work before portfolio addresses exist.
      const filter = page.getByRole('radiogroup', { name: 'Filter the queue' });
      await expect(filter.getByRole('radio', { name: 'Portfolio addresses Not yet available' })).toBeAttached();
      await expect(filter.getByRole('radio', { name: 'Reports Not yet available' })).toBeAttached();
      await expect(card(page, warehouse)).toContainText(
        'Asks for a photo and states an age limit of 30. Neither is evidence of ability to do the job.',
      );
      await expect(card(page, warehouse)).toContainText(
        'Suggested: Remove the photo request, then remove the age limit.',
      );
      await expect(card(page, fee)).toContainText('Asks applicants to pay. A job must cost them nothing.');
      await expectAccessible(page);

      // "No problem" on the payment-flagged listing, by keyboard, through the preview.
      const noProblem = card(page, fee).getByRole('radio', { name: 'No problem' });
      await hydrated(noProblem);
      await noProblem.focus();
      await page.keyboard.press('Space');
      await expect(noProblem).toBeChecked();
      await card(page, fee)
        .getByRole('button', { name: `Review decision for ${fee}` })
        .focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: `No problem with ${fee}?` });
      await expect(dialog).toContainText('Nothing changes until you confirm.');
      await expectAccessible(page);
      await dialog.getByRole('button', { name: 'Confirm' }).focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await expect(card(page, fee)).toHaveCount(0);
      await expect(page.getByText('Decision recorded.')).toBeVisible();

      // #189: after "No problem" the listing gets its JobPosting data and its sitemap entry.
      const visitor = await browser.newPage({ baseURL: baseURL ?? '' });
      await visitor.goto(feeHref);
      await expect(visitor.locator('script[type="application/ld+json"]')).toHaveCount(1);
      await expect(visitor.locator('meta[name="robots"]')).toHaveCount(0);
      expect(await (await request.get('/sitemap.xml')).text()).toContain(feeHref);

      // Scenario: Ask for a fix: the owner is emailed, and the listing stays published.
      const forklift = `${made.jobs.forklift.title} · ${made.workspace}`;
      const fix = card(page, forklift);
      await fix.getByText('Ask for a fix', { exact: true }).click();
      await fix
        .getByRole('textbox', { name: 'Message to the owner (required)' })
        .fill('Please take out the photo request.');
      await fix
        .getByRole('textbox', { name: 'Reason (required, shown to the owner)' })
        .fill('A photo is not evidence.');
      await fix.getByRole('button', { name: `Review decision for ${forklift}` }).click();
      const asking = page.getByRole('dialog', { name: `Ask the owner to fix ${forklift}?` });
      await expect(asking).toContainText('The owner is emailed your message and reason.');
      await asking.getByRole('button', { name: 'Confirm' }).click();
      await expect(asking).toBeHidden();
      await expect(card(page, forklift)).toHaveCount(0);
      expect((await moderationEmails(made, made.jobs.forklift.id)).length).toBe(1);
      expect((await request.get(await jobHref(visitor, made.jobs.forklift.title))).status()).toBe(200);

      // Scenario: Reason required, then Remove unpublishes: the reason's label is the error and nothing changes.
      const remove = card(page, warehouse);
      // The radio is visually hidden inside its segment: pick it by its label, as a person does.
      await remove.getByText('Remove', { exact: true }).click();
      await expect(remove.getByRole('radio', { name: 'Remove' })).toBeChecked();
      await remove
        .getByRole('textbox', { name: 'Message to the owner (required)' })
        .fill('Please take out the photo request.');
      await remove.getByRole('button', { name: `Review decision for ${warehouse}` }).click();
      await expect(remove.getByRole('alert')).toHaveText('Reason (required, shown to the owner)');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expectAccessible(page);
      await remove
        .getByRole('textbox', { name: 'Reason (required, shown to the owner)' })
        .fill('A photo is not evidence.');
      await remove.getByRole('button', { name: `Review decision for ${warehouse}` }).click();
      const removing = page.getByRole('dialog', { name: `Remove ${warehouse}?` });
      await expect(removing).toContainText('Nothing is deleted: its applications and candidates stay as they are.');
      await removing.getByRole('button', { name: 'Confirm' }).click();
      await expect(removing).toBeHidden();
      await expect(card(page, warehouse)).toHaveCount(0);
      await visitor.goto(warehouseHref);
      await expect(visitor.getByText('This job is no longer open')).toBeVisible();
      await visitor.close();
    } finally {
      await unpublishAll(made);
    }
  });
}
