import { createAudit } from '@credalent/audit/composition';
import { createIdentity } from '@credalent/identity/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import type { SettingsPatch } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { expectRefused } from './refused.ts';
import { openAreas } from './settings-areas.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-108, J1: Workspace settings in the Settings artboard's sections. A workspace of its own, so the timings other
// specs read never change: its admin, a Head of Engineering who owns two jobs, and an open invitation for the CPO,
// Payments. Zaid is a recruiter in Oasis Talent (seed.ts).

const SAVED = 'Settings saved. New links, invitations and sessions use them. Existing ones keep their expiry.';
const stamp = Date.now();
const admin = `settings.admin.${stamp}@example.com`;
const name = `Settings Partners ${stamp}`;
let workspaceId = '';
let adminId = '';

async function inWorkspace<T>(run: (db: ReturnType<typeof createDb>) => Promise<T>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await run(db);
  } finally {
    await db.$client.end();
  }
}

/** Sets the workspace's settings through the module, as an admin would. */
const setSettings = (patch: SettingsPatch) =>
  inWorkspace((db) => {
    const workspaces = createWorkspaces(db, createAudit(db));
    return workspaces.withWorkspace({ userId: adminId }, workspaceId, (ctx) => workspaces.updateSettings(ctx, patch));
  });

test.beforeAll(async () => {
  ({ workspaceId, creatorUserId: adminId } = await approvedWorkspace(admin, name));
  await inWorkspace(async (db) => {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const head = await syntheticUser(db, `settings.head.${stamp}@example.com`);
    // AIV-P1-381: a real name, so no login handle shows (syntheticUser names a user by their handle).
    await createIdentity(db, { trustedIssuer: 'e2e-seed' }).setDisplayName(head, 'Hana Owner');
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${head}, 'hiring_owner', 'active', 'Head of Engineering')`),
    );
    await workspaces.withWorkspace({ userId: adminId }, workspaceId, async (ctx) => {
      for (const title of ['Senior AI Engineer', 'Staff Backend Engineer'])
        await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic settings job.`,
          hiringOwnerUserId: head,
          synthetic: true,
        });
      const payments = await jobs.createJob(ctx, {
        title: 'Senior Product Manager, Payments',
        jobType: 'ai_llm_engineering',
        description: 'Senior Product Manager, Payments, synthetic settings job.',
        synthetic: true,
      });
      // Emailed (a sender is given), so the row reads "invited", not "link copied".
      await workspaces.inviteMember(
        ctx,
        {
          email: `settings.cpo.${stamp}@example.com`,
          role: 'hiring_owner',
          title: 'CPO, Payments',
          jobIds: [payments.id],
          clientIds: [],
        },
        async () => {},
      );
    });
  });
});

async function openFromSidebar(page: Page, email: string) {
  await signIn(page, { email });
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true });
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  await openAreas(page);
}
const reminders = (page: Page) => page.getByLabel('Evidence request reminders');
const saveDefaults = (page: Page) => page.getByRole('button', { name: 'Save defaults' });

// AIV-P1-381, AIV-P1-516
test('Scenario: Reminder presets save the stored timings, and the change is audited', async ({ page }) => {
  await setSettings({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  await expect(reminders(page).locator('option:checked')).toHaveText('After 2 days, at most twice');
  // Retried until React has hydrated: a choice made before it is lost (the server-rendered select keeps its value).
  await expect(async () => {
    await reminders(page).selectOption({ label: 'After 3 days, once' });
    await saveDefaults(page).click();
    await expect(page.getByText(SAVED)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const stored = await inWorkspace((db) =>
    withWorkspace(db, workspaceId, async (tx) => ({
      value: (await tx.execute<{ value: Record<string, unknown> }>(sql`select value from workspaces.settings`))[0]
        ?.value,
      audited: [
        ...(await tx.execute<{ after: Record<string, unknown> }>(
          sql`select after from audit.entry where action = 'workspace.settings_changed' order by occurred_at desc, seq desc limit 1`,
        )),
      ],
    })),
  );
  expect(stored.value).toMatchObject({ evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 });
  expect(stored.audited).toEqual([{ after: { evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 } }]);
  await page.reload();
  await expect(reminders(page).locator('option:checked')).toHaveText('After 3 days, once');
});

test('Scenario: Other roles read only', async ({ page }) => {
  await openFromSidebar(page, 'zaid@example.com');
  await expect(page.getByText('Only an admin can change these settings')).toBeVisible();
  for (const button of ['Save defaults', 'Save timings', 'Save branding', 'Invite member', 'Turn on', 'Turn off'])
    await expect(page.getByRole('button', { name: button })).toHaveCount(0);
  await expect(reminders(page)).toBeDisabled();
  // Inside the closed "Links and reminders", so by its label: the role engine skips folded content.
  await expect(page.getByLabel('Client shortlist link lasts')).toHaveAttribute('readonly', '');
  // Only an admin lists members; the role guide is for everyone.
  await expect(page.getByRole('table', { name: 'Members and open invitations' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'What each role can do' })).toBeVisible();
  await expectAccessible(page);
});

// The admin check itself is mutation-checked in tests/integration/src/workspaces.test.ts (updateSettings without
// authorize). This proves the refused save reaches the 403 page and stores nothing.
test('Scenario: A save by someone no longer an admin is refused with the 403 page and changes nothing', async ({
  page,
}) => {
  await setSettings({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  await expect(async () => {
    await reminders(page).selectOption({ label: 'Never' });
    await expect(reminders(page).locator('option:checked')).toHaveText('Never', { timeout: 1000 });
  }).toPass();
  await expectRefused(page, admin, sql`select value from workspaces.settings where workspace_id = ${workspaceId}`, () =>
    saveDefaults(page).click(),
  );
});
