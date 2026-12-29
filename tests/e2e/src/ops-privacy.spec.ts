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
  // AIV-P5-061: a confirmed correction request, as the candidate's emailed link leaves it, old enough to be first.
  const [accountId, correctionId, correctedId] = [uuidv7(), uuidv7(), uuidv7()];
  const description = 'My notice period is 30 days, not 90';
  await withDb((db) =>
    withWorkspace(db, workspaceId, async (tx) => {
      await recordDeletionRequest(tx, workspaceId, personId, createAudit(db), new Date());
      await tx.execute(sql`insert into candidates.outbox
        (id, workspace_id, type, payload, dedupe_key, correlation_id, occurred_at, next_attempt_at, parked_reason)
        values (${eventId}, ${workspaceId}, ${type}, '{}', ${`e2e:${eventId}`}, ${eventId}, now(), now(),
          'no queue for event type')`);
      await tx.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
        created_at) values (${correctedId}, ${workspaceId}, 'Arjun Menon', '{}', '{}', true, now())`);
      await tx.execute(sql`insert into candidates.privacy_request (id, account_id, kind, status, token_hash,
        requested_at, lapses_at, verified_at, workspace_ids) values (${correctionId}, ${accountId}, 'correct',
        'verified', ${`e2e:${correctionId}`}, '2026-01-01', '2026-01-15', '2026-01-02', ${`{${workspaceId}}`}::uuid[])`);
      await tx.execute(sql`insert into candidates.correction_task (workspace_id, request_id, candidate_ids,
        description, requested_at) values (${workspaceId}, ${correctionId}, ${`{${correctedId}}`}::uuid[],
        ${description}, '2026-01-01')`);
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

  await row.getByRole('button', { name: /^Delete my data/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete my data: preview' });
  await dialog.getByRole('button', { name: 'Delete across 1 workspace' }).click();
  await expect(dialog).toBeHidden();
  // Approved, not "Done": only the erasure's own report ends it (AIV-P5-086).
  await expect(row).toContainText('In progress');
  expect(await audited('candidate.erasure_approved')).toEqual([{ actor_type: 'operator' }]);

  // AIV-P5-061: the operator sends the correction on, and never sees what it says.
  const correction = page
    .getByRole('row')
    .filter({ hasText: 'Correct my data' })
    .filter({
      hasText: `…${accountId.slice(-3)}`,
    });
  await expect(correction).toContainText('Identity verified');
  await expect(correction).toContainText('Overdue');
  await correction.getByRole('button', { name: /^Send to the workspaces/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send', exact: true }).click();
  await expect(correction).toContainText('With the workspace');
  await expect(page.getByRole('main')).not.toContainText(description);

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
  // The workspace's admin reads it and marks it done (AIV-P5-061).
  await rhea.goto('/app/settings/data-requests');
  await expect(rhea.getByRole('main')).toContainText(description);
  await expectAccessible(rhea);
  await rhea.getByRole('button', { name: 'Mark done: Arjun Menon' }).click();
  const done = rhea.getByRole('dialog');
  await done.getByRole('textbox', { name: 'What did you do?' }).fill('Updated the notice period');
  await done.getByRole('button', { name: 'Mark done' }).click();
  await expect(rhea.getByRole('main')).toContainText('No requests are waiting.');
  await context.close();
});
