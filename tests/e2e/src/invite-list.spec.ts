import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createConsumer } from '@credalent/db/consumer';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createPreparedQueue } from '@credalent/notifications/composition';
import { createTeamInvitationHandler, createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { newAddress, signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-211, J1: an admin brings a short list, corrects one row and sends it. Only a browser posts a real file to the
// server action and sees the page follow the worker. This harness runs no worker, so the spec plays it through its own
// consumer and handler, as sheet-import.spec.ts does. Files that cannot be used, each problem and its fix, short places
// and the refusals are component and integration tests (TeamImport.test.tsx, tests/integration/src/team-import.test.ts).
const ENCRYPTION_KEY = Buffer.from('e2e-only-not-a-secret-e2e-only!!').toString('base64');

/** Invites everyone the workspace's outbox asks for, as the worker does; what is stored after it. */
async function playWorker(workspaceId: string, admin: string) {
  const db = createDb(databaseUrl, { max: 2 });
  try {
    const audit = createAudit(db);
    const consumer = createConsumer({
      db,
      queue: 'notifications',
      handlers: [
        createTeamInvitationHandler({
          audit,
          workspaces: createWorkspaces(db, audit),
          teamEmails: async () => [admin],
          placesFree: async () => null,
          send: createPreparedQueue({ encryptionKey: ENCRYPTION_KEY }),
        }) as never,
      ],
      now: () => new Date(),
    });
    const events = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string; payload: unknown }>(sql`select id, payload from workspaces.outbox order by id`),
    );
    for (const { id, payload } of events)
      await consumer.handle({
        body: {
          id,
          type: 'TeamInvitationRequested.v1',
          workspaceId,
          payload,
          occurredAt: new Date().toISOString(),
          correlationId: null,
        },
        deliveryCount: 1,
        complete: async () => {},
        abandon: () => Promise.reject(new Error('not handled')),
        deadLetter: (reason) => Promise.reject(new Error(reason)),
      });
    return await withWorkspace(db, workspaceId, async (tx) => ({
      invited: [
        ...(await tx.execute<{ email: string; role: string }>(
          sql`select email, role from workspaces.invitation order by id`,
        )),
      ].map((row) => ({ ...row })),
      emails: Number(
        [...(await tx.execute<{ n: string }>(sql`select count(*) as n from notifications.message`))][0]?.n,
      ),
      audited: Number(
        [
          ...(await tx.execute<{ n: string }>(
            sql`select count(*) as n from audit.entry where action = 'member.invited'`,
          )),
        ][0]?.n,
      ),
    }));
  } finally {
    await db.$client.end();
  }
}

test('an admin brings a list, corrects one person and sends it; each gets one invitation', async ({ page }) => {
  const admin = newAddress('mariam.list');
  const { workspaceId } = await approvedWorkspace(admin, `List Talent ${Date.now()}`);
  await signIn(page, { email: admin });
  await page.goto('/app/settings/members');
  await page.getByRole('link', { name: 'Add many at once' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add many at once' })).toBeVisible();
  await hydrated(page.getByRole('button', { name: 'Choose a file' }));
  await page.locator('input[type="file"]').setInputFiles({
    name: 'New recruiters January.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Name,Email,Role,Group\r\nHala M,hala@example.com,Recruiter,\r\nOmar F,omar@example.com,Admin,\r\nNoura,noura@example,Recruiter,\r\n',
    ),
  });
  await expect(page.getByText('3 people found')).toBeVisible();
  await page.getByRole('button', { name: 'Correct the email of Noura' }).click();
  const fix = page.getByRole('dialog', { name: 'Correct the email of Noura' });
  await fix.getByRole('textbox', { name: 'Work email' }).fill('noura@example.com');
  await fix.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Noura was corrected.')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Send 3 invitations' }).click();
  const preview = page.getByRole('dialog', { name: 'Preview: add 3 people' });
  await expect(preview.getByRole('listitem')).toHaveText(['1 person as Workspace admin', '2 people as Recruiter']);
  await preview.getByRole('button', { name: 'Send 3 invitations' }).click();
  await expect(page.getByText('0 of 3 people invited so far')).toBeVisible();

  expect(await playWorker(workspaceId, admin)).toEqual({
    invited: [
      { email: 'hala@example.com', role: 'recruiter' },
      { email: 'omar@example.com', role: 'admin' },
      { email: 'noura@example.com', role: 'recruiter' },
    ],
    emails: 3,
    audited: 3,
  });
  // The page follows the worker by itself.
  await expect(page.getByText('3 people invited.')).toBeVisible();
});
