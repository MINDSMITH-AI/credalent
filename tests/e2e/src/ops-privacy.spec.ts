import { createAudit } from '@credalent/audit/composition';
import { recordDeletionRequest } from '@credalent/candidates/composition';
import { uuidv7, withWorkspace } from '@credalent/db';
import { createDb, type Db } from '@credalent/db/client';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P1-404 (#1219) and AIV-P1-425: the operator's deletion request queue and parked events list. Each run makes its
// own synthetic workspace with one request and one parked event. Runs in the "shared" project: both lists are platform
// wide.

const withDb = async <T>(work: (db: Db) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.$client.end();
  }
};

test('Feature: an operator works the deletion request queue and sends a parked event again', async ({
  browser,
  page,
  baseURL,
}) => {
  const stamp = `${Date.now()}`;
  const owner = `rhea.recruiter+privacy-${stamp}@example.com`;
  const name = `Northwind Talent ${stamp}`;
  const { workspaceId } = await approvedWorkspace(owner, name);
  const [personId, eventId, type] = [uuidv7(), uuidv7(), `PersonCreated${stamp}.v1`];
  await withDb((db) =>
    withWorkspace(db, workspaceId, async (tx) => {
      await recordDeletionRequest(tx, workspaceId, personId, createAudit(db), new Date());
      await tx.execute(sql`insert into candidates.outbox
        (id, workspace_id, type, payload, dedupe_key, correlation_id, occurred_at, next_attempt_at, parked_reason)
        values (${eventId}, ${workspaceId}, ${type}, '{}', ${`e2e:${eventId}`}, ${eventId}, now(), now(),
          'no queue for event type')`);
    }),
  );
  const audited = (action: string) =>
    withDb((db) =>
      withWorkspace(db, workspaceId, async (tx) => [
        ...(await tx.execute<{ actor_type: string }>(sql`select actor_type from audit.entry where action = ${action}`)),
      ]),
    );

  await signIn(page, { email: PIA });
  await page.goto('/ops/privacy');
  const row = page.getByRole('row').filter({ hasText: name }).filter({ hasText: 'Candidate ·' });
  await expect(row).toContainText('Due in 30 days');
  await expect(row).toContainText('Open');
  await row.getByRole('button', { name: /^Show details/ }).click();
  await expect(page.getByRole('main')).toContainText('Asked ');
  await expect(page.getByRole('main')).not.toContainText(personId);
  await expectAccessible(page);

  await row.getByRole('button', { name: /^Change status/ }).click();
  const dialog = page.getByRole('dialog', { name: /^Change status of Candidate/ });
  await dialog.getByLabel('Reason (required)').fill('Workspace admin deleted the person');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Done');
  await expect(
    page.getByRole('region', { name: 'Completed' }).getByRole('row').filter({ hasText: name }).first(),
  ).toBeVisible();
  expect(await audited('candidate.deletion_request_marked')).toEqual([{ actor_type: 'operator' }]);

  await page.goto('/ops/events');
  const parked = page.getByRole('row').filter({ hasText: type });
  await expect(parked).toContainText('No queue takes this event type');
  await expectAccessible(page);
  await parked.getByRole('button', { name: `Send again: ${type}` }).click();
  await expect(parked).toHaveCount(0);
  expect(await audited('outbox.event_requeued')).toEqual([{ actor_type: 'operator' }]);

  // A recruiter is refused both pages.
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const rhea = await context.newPage();
  await signIn(rhea, { email: owner });
  for (const path of ['/ops/privacy', '/ops/events']) expect((await rhea.goto(path))?.status()).toBe(403);
  await context.close();
});
